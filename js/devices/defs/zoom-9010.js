// Zoom 9010 (four-channel multi-effect with four Groups of effect slots): editor from its software A00
// (docs/devices/zoom-9010.md; the effects, patches and messages are in zoom-9010-format.js).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { fxGenerator } from './fx-generator.js';
import { varied } from './neutral-values.js';
import * as F from './zoom-9010-format.js';

const { GROUPS, CLASSES, SIZE, N_PATCHES, msg, isZoom, idOf, isStore, prepare, slotOf, groupOf, groupInfo } = F;
const ID = 'zoom-9010', WHO = 'Zoom 9010', SLOTS = 7, MOST = 16;
const asOptions = (texts, from = 0) => texts.map((s, v) => [v + from, s]);
const signed = (min, unit) => (v) => `${v > 0 && min < 0 ? '+' : ''}${v}${unit ? ` ${unit}` : ''}`;
export const patchLabel = (n) => String(n + 1).padStart(2, '0');

// ---------------------------------------------------------------- parameters
const editOut = (data, ctx) => msg.edit(prepare(data), ctx);
const live = { send: (_v, ctx, data) => editOut(data, ctx), sendKey: 'edit' };
const WORDS = { Dly: 'delay', Lvl: 'level', Frq: 'frequency', ModFrq: 'mod frequency', ModDep: 'mod depth', ModDly: 'mod delay', Dep: 'depth', Ofst: 'offset', FB: 'feedback', Mod: 'Mod', '1stDly': 'first delay', XDly: 'cross delay', XTaps: 'Cross taps', HiFrqSft: 'High freq shift', AttackClip: 'Attack clip', T: 'time', Rev: 'Reverb', Hi: 'high', Lo: 'low', F: 'freq', G: 'gain', Trig: 'Trigger', LoEQ: 'low EQ', HiEQ: 'high EQ', 'H/L': 'high / low', Bal: 'balance', Damp: 'damp', Cut: 'cut', Width: 'width', Angle: 'angle', Time: 'time', Depth: 'depth', Mask: 'mask', Mode: 'mode', Voices: 'voices' };
/** "L-LoEQ F" of the display as "L low EQ freq". */
export function labelOf(s) {
  const t = s.replace(/^([LR])-/, '$1 ').split(' ').map((w) => WORDS[w] ?? w).join(' ');
  return t[0].toUpperCase() + t.slice(1);
}
const HIDE = { hidden: true };
const fxOf = (d, i) => slotOf(d, i)?.fx;
const typeOptions = (s) => [...asOptions(CLASSES[s.k].map((f) => (f.name === 'THRU' ? 'THRU' : f.name.replace(/ [ABCD]$/, '')))), ...(s.fx ? [] : [[s.id, `Card effect ${s.id & 127}`]])];
const byte = (d, i, k) => d[(slotOf(d, i)?.at ?? 0) + k] ?? 0;
function slotParams(i) {
  const group = `Effect ${i + 1}`, on = (f) => (d) => { const s = slotOf(d, i); return s ? f(d, s) ?? {} : HIDE; };
  const out = [{
    key: `s${i}Type`, group, label: 'Effect', options: asOptions(CLASSES.B.map((f) => f.name)), relayout: true, ...live,
    get: (d) => slotOf(d, i)?.id ?? 0, set: (d, v) => { const s = slotOf(d, i); if (s && v !== s.id && CLASSES[s.k][v]) F.setEffect(d, i, v); },
    dynamic: on((_d, s) => ({ options: typeOptions(s) })), help: `Slot E${i + 1}. A new effect starts with the values that the unit gives it, without modulation. THRU: no effect.`,
  }];
  for (let n = 0; n < MOST; n++) {
    const at = (d) => slotOf(d, i)?.fx?.params[n];
    const base = { group, ...live, get: (d) => { const p = at(d); return p ? F.getParam(d, slotOf(d, i), p) : 0; }, set: (d, v) => { const p = at(d); if (p) F.setParam(d, slotOf(d, i), p, v); } };
    const text = (d, p) => { const show = p.list ? (v) => p.list[v] : signed(p.min, p.unit); return `"P${String(n + 1).padStart(2, '0')} ${p.label}" on the display, ${show(p.min)} to ${show(p.max)}, at first ${show(p.def)}.`; };
    out.push(
      { key: `s${i}p${n + 1}`, label: `Setting ${n + 1}`, min: -100, max: 990, ...base, dynamic: (d) => { const p = at(d); return p && !p.list ? { label: labelOf(p.label), min: p.min, max: p.max, format: signed(p.min, p.unit), help: text(d, p) } : HIDE; } },
      { key: `s${i}l${n + 1}`, label: `Setting ${n + 1}`, options: asOptions(F.TEXTS.lfo), ...base, dynamic: (d) => { const p = at(d); return p?.list ? { label: labelOf(p.label), options: asOptions(p.list), help: text(d, p), ...(p.list.length > 260 ? { control: 'list' } : {}) } : HIDE; } },
    );
  }
  for (const m of [1, 2]) {
    const put = (k, f) => (d, v) => { const s = slotOf(d, i); if (s) d[s.at + k] = f(d[s.at + k], v); };
    const mine = (more) => (d) => (fxOf(d, i) ? more?.(d) ?? {} : HIDE), what = `Real time modulation ${m} ("MOD${m}" on the display)`;
    out.push(
      { key: `s${i}m${m}t`, group, label: `MOD${m} target`, options: asOptions(Array.from({ length: MOST }, (_, k) => `P${k + 1}`)), ...live, get: (d) => (byte(d, i, 5) >> (m === 1 ? 0 : 4)) & 15, set: put(5, (b, v) => (m === 1 ? (b & 0xf0) | v : (b & 15) | (v << 4))),
        dynamic: mine((d) => ({ options: asOptions(fxOf(d, i).params.map((p) => labelOf(p.label))) })), help: `${what}: the setting that it moves.` },
      { key: `s${i}m${m}s`, group, label: `MOD${m} source`, options: [[0, `PEDAL${m}`], ...F.SOURCES], ...live, get: (d) => byte(d, i, m), set: put(m, (_b, v) => v), dynamic: mine(), help: `${what}: the pedal at the unit or a MIDI message. For MIDI, set Modulation to ON on the MIDI Setup page of the unit.` },
      { key: `s${i}m${m}a`, group, label: `MOD${m} amount`, min: -100, max: 100, format: signed(-1, '%'), ...live, get: (d) => (byte(d, i, m + 2) << 24) >> 24, set: put(m + 2, (_b, v) => v & 255), dynamic: mine(), help: `${what}: how far the source moves the setting, up or down. 0 %: not at all.` },
    );
  }
  return out;
}
const PAN = (v) => (v ? `${v < 0 ? 'L' : 'R'} ${Math.abs(v)}` : 'C');
const LR = (v) => (v ? `${v < 0 ? 'L' : 'R'} +${F.TEXTS.mix[Math.abs(v)]}` : 'C');
function routingParams() {
  const out = [];
  for (const g of [2, 3, 4]) for (const [n, r] of GROUPS[g - 1].routing.entries()) {
    const [, side, k, no] = r.label.match(/^(Mix|Send)(\d) (Lvl|Pan|Dly)$/) ? [0, r.label.match(/^(Mix|Send)/)[0], r.label.slice(-3), r.label.match(/\d/)[0]] : r.label.match(/^([MS])dlyLR(\d)$/) ? [0, r.label[0] === 'M' ? 'Mix' : 'Send', 'LR', r.label.at(-1)] : [0, null];
    const shape = r.kind === 'ext' ? { options: asOptions(F.EXT) } : r.kind === 'mix' ? { options: asOptions(F.TEXTS.mix) } : { min: r.min, max: r.max, format: r.kind === 'pan' ? PAN : r.kind === 'mixLR' ? LR : signed(0, r.kind) };
    out.push({
      key: `g${g}r${n + 1}`, group: g === 2 ? (side === 'Mix' ? 'Mix' : 'Send') : 'Routing', label: side ? `${side} ${no} ${{ Lvl: 'level', Pan: 'pan', Dly: 'delay', LR: 'delay L/R' }[k]}` : r.kind === 'ext' ? `External effect ${r.label.at(-1)}` : 'Out Assign', ...shape, ...live,
      get: (d) => (groupOf(d) === g ? F.readBits(d, r.at, r.bits, r.min < 0) : r.def), set: (d, v) => { if (groupOf(d) === g) F.writeBits(d, r.at, r.bits, v); }, dynamic: (d) => (groupOf(d) === g ? {} : HIDE),
      help: `"R${String(n + 1).padStart(2, '0')} ${r.label}" on the page Routing Parameter.${r.kind === 'ext' ? ' Where the chain E1 to E7 goes out to an external effect and comes back.' : k === 'LR' ? ' The delay of one side more than of the other.' : ''}`,
    });
  }
  return out;
}
const patchParams = [
  { key: 'group', group: 'Patch', label: 'Group', offset: 0, options: GROUPS.map((G, i) => [i + 1, `${i + 1}  ${['One effect for four outputs', 'Four sends with a mixer', 'Four effects', 'Chain of seven effects'][i]}`]), relayout: true, ...live,
    set: (d, v) => { if (v === groupOf(d) || !GROUPS[v - 1]) return; const name = F.nameOf(d); d.set(F.setName(F.initPatch(v), name)); }, get: groupOf,
    help: 'RTG 1-4. Another Group starts an empty patch. The unit plays and stores only patches of the Group that its panel has chosen: EDIT key to the page GRP, Group Change.' },
  ...Array.from({ length: SLOTS }, (_, i) => slotParams(i)).flat(), ...routingParams(),
  ...Array.from({ length: F.NAME }, (_, i) => ({ key: `name${i}`, group: 'Patch', label: `Name ${i + 1}`, offset: i + 1, min: 32, max: 125, kind: 'char', hidden: true })),
];
const LAYOUT = [{ group: 'Patch' }, ...Array.from({ length: SLOTS }, (_, i) => ({ group: `Effect ${i + 1}` })), { group: 'Mix' }, { group: 'Send' }, { group: 'Routing' }];

// ---------------------------------------------------------------- reading and storing
const readAll = (api) => api.request(msg.getAll(api.ctx), F.isAll, F.patchesFrom);
const readEdit = (api) => api.request(msg.getEdit(api.ctx), F.isEdit, F.editFrom);
export const storeMessage = (n, data, ctx) => [editOut(data, ctx), msg.store(n, ctx)];
const undo = [];
/** Map of patch number -> its bytes after these messages. */
function storesOf(msgs) {
  const out = new Map(); let edit = null;
  for (const m of msgs) {
    if (F.isEdit(m)) edit = F.editFrom(m);
    else if (isStore(m)) out.set(m[5], edit && prepare(edit));
    else if (F.isAll(m)) F.patchesFrom(m).forEach((p, n) => out.set(n, prepare(p)));
  }
  return out;
}
/** Groups of the patches that go through the edit buffer: the unit ignores those of another Group, and would then store the old sound. */
const groupsOf = (msgs) => [...new Set(msgs.filter(F.isEdit).map((m) => groupOf(F.editFrom(m))))];
async function beforeWrite(api, msgs) {
  const ns = [...storesOf(msgs).keys()];
  if (!ns.length) return true;
  if (msgs.some(isStore)) {
    const now = groupOf(await readEdit(api)), other = groupsOf(msgs).filter((g) => g !== now);
    if (other.length) { api.toast(`Nothing is stored: the unit is in Group ${now}, and ${other.length > 1 ? 'patches are' : 'the patch is'} for Group ${other.join(', ')}. Change it on the unit: EDIT key to the page GRP, Group Change.`, 'warn', 12000); return false; }
  }
  const all = await readAll(api); undo.push(new Map(ns.map((n) => [n, all[n]]))); undo.splice(0, undo.length - 20);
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
    const all = await readAll(api); for (const [n, p] of last) all[n] = p; // all patches in one message: it works in every Group
    await api.send([msg.all(all, api.ctx)]);
    const bad = await missing(api, last);
    if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. Try again.`, 'warn', 10000); return false; }
    undo.pop(); api.toast('The last store is undone.', 'good'); api.refresh?.(); return true;
  },
};
/** Messages from a file get the channel of the unit and values that it knows. */
function rewriteOnSend(raw, ctx) {
  if (F.isAll(raw)) return [msg.all(F.patchesFrom(raw).map(prepare), ctx)];
  if (F.isEdit(raw)) return [editOut(F.editFrom(raw), ctx)];
  return null;
}
function sendQuestion(msgs) {
  const n = storesOf(msgs).size;
  return n ? { title: 'Replace patches', text: `Replace ${n === N_PATCHES ? 'all 60 user patches' : `${n} user patch${n > 1 ? 'es' : ''}`} on the ${WHO}? The editor reads the old ones first (3 seconds): Put back writes them again.`, ok: 'Replace' } : null;
}

// ---------------------------------------------------------------- patches of our own, simulator
/** use: names of effects for the slots of the Group, null for THRU. */
export function startPatch(name, group = 1, use = []) {
  const d = F.initPatch(group), G = groupInfo(d);
  use.forEach((fx, i) => { if (!fx || !G.slots[i]) return; const id = CLASSES[G.slots[i]].findIndex((f) => f.name === fx); if (id > 0) F.setEffect(d, i, id); });
  return prepare(F.setName(d, name));
}
/** The demo unit's patches. */
export function demoPatch(n) {
  const group = 1 + (n % 4), G = GROUPS[group - 1];
  const d = startPatch(`DEMO ${n + 1}`, group, [...G.slots].map((k, i) => ((n + i) % 3 === 2 && G.slots.length > 1 ? null : CLASSES[k][1 + ((n >> 2) + i) % (CLASSES[k].length - 1)].name)));
  [...G.slots].forEach((_, i) => { const s = slotOf(d, i); s.fx.params.forEach((p, k) => { if (p.max - p.min > 10) F.setParam(d, s, p, p.min + varied(F.getParam(d, s, p) - p.min, p.max - p.min, n + k)); }); });
  return prepare(d);
}
function simulate() {
  const st = { channel: 0, edit: demoPatch(0), patches: Array.from({ length: N_PATCHES }, (_, n) => demoPatch(n)) };
  const ack = (id) => [[0xf0, 0x52, st.channel, 1, id, 0xf7]];
  return {
    state: st,
    handle(d) {
      if (d[0] === 0xf0 && d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [[0xf0, 0x7e, st.channel, 6, 2, 0x52, 1, 0, 0, 0, 0x30, 0x30, 0x41, 0x30, 0xf7]];
      if (!isZoom(d) || (d[2] !== st.channel && d[2] !== 0x7f)) return null;
      const ctx = { channel: st.channel };
      switch (idOf(d)) {
        case 0x11: return [msg.edit(st.edit, ctx)];
        case 0x13: return [msg.all(st.patches, ctx)];
        case 0x12: if (!isStore(d)) return []; st.patches[d[5]] = Uint8Array.from(st.edit); return ack(0x14);
        case 0x21: { if (!F.isEdit(d)) return []; const p = F.editFrom(d); if (p[0] !== st.edit[0]) return []; st.edit = p; return ack(0x15); }
        case 0x22: if (!F.isAll(d)) return []; st.patches = F.patchesFrom(d); return ack(0x15);
        default: return [];
      }
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
const NAMES = { 0x11: 'request edit buffer', 0x13: 'request all user patches', 0x14: 'done', 0x15: 'received', 0x22: 'all user patches' };
function describe(raw) {
  if (!isZoom(raw)) return null;
  const who = `${WHO} (ch ${raw[2] === 127 ? 'all' : raw[2] + 1})`;
  if (F.isEdit(raw)) return `${who} edit buffer "${F.nameOf(F.editFrom(raw))}"`;
  if (isStore(raw)) return `${who} store the edit buffer as user patch ${patchLabel(raw[5])}`;
  return `${who} ${NAMES[idOf(raw)] ?? `message ${idOf(raw).toString(16)}`}`;
}
function libraryItems(msgs) {
  const items = [];
  for (const m of msgs) {
    const ctx = { channel: m[2] & 15 };
    if (F.isAll(m)) F.patchesFrom(m).forEach((p, n) => items.push({ key: `p${n}`, label: `User ${patchLabel(n)}`, name: F.nameOf(p), object: 'effect', data: p, msgs: storeMessage(n, p, ctx) }));
    else if (F.isEdit(m)) { const d = F.editFrom(m); items.push({ key: `e${items.length}`, label: 'Edit buffer', name: F.nameOf(d), object: 'effect', data: d, msgs: [m] }); } else items.push({ key: `o${items.length}`, label: isZoom(m) ? `${WHO} message` : 'Other message', name: '', object: null, msgs: F.harmful(m) ? [] : [m] });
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
const find = (s, names) => { for (const n of [].concat(names)) { const p = s.fx.params.find((x) => x.label === n); if (p) return p; } return null; };
const raw = (d, s, names) => { const p = find(s, names); return p ? F.getParam(d, s, p) : undefined; };
const part = (d, s, names) => { const p = find(s, names); return p ? u(F.getParam(d, s, p), p.max, Math.max(0, p.min)) : undefined; };
const shown = (d, s, names) => { const p = find(s, names); if (!p) return undefined; const v = F.getParam(d, s, p); return Number.parseFloat(p.list ? p.list[v] : v) || 0; };
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const FAMILY = [[/^(GATE )?REVERB|^E\/REFL/, 'reverb'], [/^ECHO/, 'delay'], [/CHORUS|FLANGER|PHASER|PITCH|TREMOLO/, 'modulation'], [/WAH/, 'wah'], [/EQUALIZER/, 'eq'], [/COMPRESSOR|LIMITER/, 'compressor'], [/DISTORTION/, 'distortion']];
const familyOf = (name) => FAMILY.find(([re]) => re.test(name))?.[1];
const MOD_NAME = (n) => (/PITCH/.test(n) ? 'Pitch shift' : /PHASER/.test(n) ? 'Phaser' : /FLANGER/.test(n) ? 'Flanger' : /TREMOLO/.test(n) ? 'Tremolo' : 'Chorus');
function toCommon(data) {
  const d = prepare(data), effects = {}, used = [];
  for (let i = 0; i < SLOTS; i++) {
    const s = slotOf(d, i); if (!s?.fx || !s.id) continue;
    const n = s.fx.name, f = familyOf(n), mix = part(d, s, ['Effect', 'L-Effect']); used.push(n);
    if (f === 'reverb') { if (effects.reverb && effects.reverb.type !== 'Early reflections') continue; effects.reverb = defined({ type: /REFL/.test(n) ? 'Early reflections' : /GATE/.test(n) ? 'Gate reverb' : 'Reverb', time: /REFL/.test(n) ? part(d, s, 'Tap Width') : u(shown(d, s, ['Rev Time', 'Rev T Hi']), 25), level: mix }); }
    else if (f === 'delay') effects.delay ??= { type: /B|C$/.test(n) ? 'Stereo echo' : 'Delay', time: u(shown(d, s, ['Delay', 'L-Delay']), DELAY_MAX_MS), feedback: u(Math.abs(raw(d, s, ['Feedback', 'L-FB'])), 99), level: mix };
    else if (f === 'modulation') { const e = defined({ type: MOD_NAME(n), rate: part(d, s, ['Mod Frq', 'L-ModFrq']), depth: part(d, s, ['Mod Depth', 'Mod Dep', 'L-ModDep']), level: mix ?? 1 }); effects.modulation ??= e; if (e.type === 'Chorus') effects.chorus ??= { ...e }; }
    else if (f === 'wah') effects.wah ??= { type: 'Auto wah', level: mix ?? 1 };
    else if (f === 'compressor') effects.compressor ??= defined({ type: n === 'LIMITER' ? 'Limiter' : 'Compressor', threshold: part(d, s, 'Threshold'), level: 1 });
    else if (f === 'distortion') effects.distortion ??= { type: 'Distortion', drive: part(d, s, 'Distortion'), level: Math.min(1, part(d, s, ['Output']) ?? 1) };
    else if (f === 'eq') effects.eq ??= { type: 'EQ', bands: [['Lo EQ', 'L-LoEQ'], ['Hi EQ', 'L-HiEQ']].map((k) => ({ kind: 'peak', hz: shown(d, s, k.map((x) => `${x} F`)), gain: raw(d, s, k.map((x) => `${x} G`)) })) };
  }
  return { model: 1, kind: 'effect', effects, extra: { family: ID, model: ID, inUse: used.join(', '), data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === ID && Array.isArray(x.data) && x.data.length === SIZE) {
    const d = Uint8Array.from(x.data);
    if (F.fit(d)) r.approximated.push('Values outside their ranges limited');
    r.mapped.push(`Patch (exact: ${x.inUse || 'all settings'})`);
    return { data: prepare(d), report: tidy(r) };
  }
  const fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, mod = [fx.modulation, fx.chorus].find(on), mt = String(mod?.type || '').toUpperCase();
  const chain = [fx.distortion, fx.compressor, fx.eq, fx.wah, fx.delay, mod].some(on);
  if (!chain && !on(fx.reverb)) {
    r.dropped.push('No effect in the source sound: the patch keeps its settings');
    return { data: prepare(base || startPatch('INIT', 1, ['REVERB D'])), report: tidy(r) };
  }
  // only a reverb: Group 1; anything else: the chain of Group 4 (E1-E6 class A, E7 class B)
  const d = F.initPatch(chain ? 4 : 1); let next = 0;
  const use = (name, what, last = false) => { const i = last ? groupInfo(d).slots.length - 1 : next++; const k = groupInfo(d).slots[i]; F.setEffect(d, i, CLASSES[k].findIndex((f) => f.name === name)); r.approximated.push(`${what} → E${i + 1} ${name}`); return slotOf(d, i); };
  const put = (s, names, v) => { const p = find(s, names); if (p && v !== undefined && !Number.isNaN(v)) F.setParam(d, s, p, clamp(Math.round(v), p.min, p.max)); };
  const ratio = (s, names, v) => { const p = find(s, names); if (p && v !== undefined) put(s, names, Math.max(0, p.min) + v * (p.max - Math.max(0, p.min))); };
  const near = (s, names, value) => { const p = find(s, names); if (!p?.list) return; const list = p.list.map((t) => Math.abs((Number.parseFloat(t) || 0) - value)); put(s, names, list.indexOf(Math.min(...list))); };
  if (on(fx.compressor)) ratio(use(/LIMIT/i.test(fx.compressor.type || '') ? 'LIMITER' : 'COMPRESSOR', 'Compressor'), 'Threshold', fx.compressor.threshold);
  if (on(fx.distortion) && (fx.distortion.drive ?? 0.5) > 0) ratio(use('DISTORTION', 'Distortion'), 'Distortion', fx.distortion.drive);
  if (on(fx.eq) && fx.eq.bands?.length) {
    const s = use('EQUALIZER A', 'EQ');
    for (const [k, lo, hi] of [['Lo EQ', 0, 700], ['Hi EQ', 700, 1e6]]) {
      const b = fx.eq.bands.filter((q) => q.hz > lo && q.hz <= hi).sort((a, q) => Math.abs(q.gain ?? 0) - Math.abs(a.gain ?? 0))[0];
      if (b) { near(s, `${k} F`, b.hz); put(s, `${k} G`, b.gain ?? 0); }
    }
    if (fx.eq.bands.length > 2) r.dropped.push('More than two EQ bands');
  }
  if (on(fx.wah)) use('AUTO WAH', 'Wah');
  if (mod) {
    const name = /PITCH|SHIFT|HARMON|OCTAV/.test(mt) ? 'PITCH SHIFTER A' : /PHAS|WAH/.test(mt) ? 'PHASER A' : /FLANG/.test(mt) ? 'FLANGER A' : 'CHORUS A';
    const s = use(name, 'Modulation'); ratio(s, 'Mod Frq', mod.rate); ratio(s, ['Mod Depth', 'Mod Dep'], mod.depth); ratio(s, 'Effect', mod.level);
    if (name === 'PITCH SHIFTER A') r.dropped.push('Pitch interval');
  }
  if (on(fx.delay)) {
    const ms = (fx.delay.time ?? 0.2) * DELAY_MAX_MS, long = ms > 490 && !on(fx.reverb), s = long ? use('ECHO B', 'Delay', true) : use('ECHO A', 'Delay'), top = long ? 990 : 490;
    if (ms > top) r.dropped.push(`Delay time over ${top} ms`);
    put(s, 'Delay', Math.max(1, ms)); if (long) { put(s, 'L-1stDly', Math.max(1, ms / 2)); put(s, 'R-1stDly', Math.max(1, ms)); }
    if (fx.delay.feedback !== undefined) put(s, 'Feedback', fx.delay.feedback * 99);
    ratio(s, 'Effect', fx.delay.level);
  }
  if (on(fx.reverb)) {
    const early = /EARLY/i.test(fx.reverb.type || ''), s = use(chain ? (early ? 'E/REFLECTION1 B' : /GATE/i.test(fx.reverb.type || '') ? 'GATE REVERB' : 'REVERB1 B') : 'REVERB D', 'Reverb', true);
    if (fx.reverb.time !== undefined) { if (find(s, 'Tap Width')) ratio(s, 'Tap Width', fx.reverb.time); else for (const k of ['Rev Time', 'Rev T Hi', 'Rev T Lo']) near(s, k, fx.reverb.time * 25); }
    ratio(s, 'Effect', fx.reverb.level);
  }
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'modulation', 'chorus', 'distortion', 'compressor', 'eq', 'wah'].includes(k)) r.dropped.push(`Effect ${k}`);
  if (base) F.setName(d, F.nameOf(base));
  return { data: prepare(d), report: tidy(r) };
}

// ---------------------------------------------------------------- definition
const isIdentity = (r) => r?.[0] === 0xf0 && r[1] === 0x7e && r[3] === 6 && r[4] === 2 && r[5] === 0x52 && r[6] === 1;
const answers = { 0x12: 0x14, 0x22: 0x15 };
export default {
  coverage: 'Edits the patch that plays (the 40 effects of the four Groups, both modulations of each effect, mixer and routing, name) and the 60 user patches with Put back. Checked with its own software A00 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'Tx SysEX, Rx SysEX', value: 'ON', where: 'EDIT key to the page MIDI Setup', need: 'everything this editor reads and sends.', required: true, more: 'Both are OFF at first. The unit keeps them.' },
    { name: 'BASIC Channel', value: 'As in the editor', where: 'EDIT key to the page MIDI Setup', need: 'the messages of the editor.', required: true, more: 'The channel is also the device number of the SysEx messages.' },
    { name: 'Group', value: 'The Group of the patch', where: 'EDIT key to the page GRP, Group Change', need: 'playing and storing a patch.', more: 'The unit ignores a patch of another Group. No MIDI message changes the Group.' },
  ],
  sysex: { manufacturer: [0x52], model: 0x01 }, keyboard: false, identity: isIdentity,
  minGap: 20,
  gapAfter: (m) => (isZoom(m) ? { 0x21: 20, 0x12: 80, 0x22: 200 }[m[4]] ?? 0 : 0),
  awaitOnSend: (m) => (isZoom(m) && answers[m[4]] ? { answer: (r) => isZoom(r) && idOf(r) === answers[m[4]], ok: () => true, timeout: m[4] === 0x22 ? 6000 : 1500 } : null),
  describe, recognise: isZoom, isOwn: isZoom, isRequest: (m) => isZoom(m) && [0x11, 0x13].includes(idOf(m)),
  simulate, libraryItems,
  neverSend: F.harmful, rewriteOnSend, sendQuestion, beforeWrite, afterSend,
  skipOnSend: (m) => (isZoom(m) && [0x11, 0x13, 0x14, 0x15].includes(idOf(m)) ? 'request(s)' : null),
  objects: [{
    key: 'effect', page: 'Patch', icon: '◆', label: 'Edit buffer', size: SIZE, autoLoad: true,
    init: () => startPatch('INIT', 1, ['REVERB D']),
    request: (ctx) => msg.getEdit(ctx), match: F.isEdit, decode: F.editFrom, receive: (m) => (F.isEdit(m) ? F.editFrom(m) : null),
    params: patchParams, name: F.nameOf, setName: (d, s) => F.setName(d, s),
    nameField: {
      length: F.NAME, get: F.nameOf, set: (d, s) => F.setName(Uint8Array.from(d), s), chars: Array.from({ length: 94 }, (_, i) => String.fromCharCode(32 + i)).join(''), keys: Array.from({ length: F.NAME }, (_, i) => `name${i}`),
      help: 'NAME, PATCH Naming: 16 letters, digits and signs', send: editOut,
    },
    patchKinds: ['effect'], toCommon, fromCommon, cols: 4, layout: LAYOUT,
    note: 'The unit plays and stores only patches of the Group that its panel has chosen.',
    sendAll: { label: 'Send to edit buffer', title: 'Send the whole patch to the unit to play; nothing is stored', memory: false, build: editOut },
    generator: fxGenerator({ params: patchParams, layout: LAYOUT, alg: ['group', ...Array.from({ length: SLOTS }, (_, i) => `s${i}Type`)], label: 'Group and effects' }),
    toSyx: editOut, fromSyx: editFromSyx,
    actions: [putBack],
    slots: {
      label: 'Patches', banks: [[0, 'User 1-60']], count: N_PATCHES, slotLabel: (_b, i) => patchLabel(i),
      note: 'Store sends the patch to the edit buffer and stores it: the unit then plays it. Its Group must be the one on the unit. The unit sends its user patches only all together (3 seconds). The Preset patches cannot be read; at first the user patches are the same.',
      writable: () => true, name: F.nameOf,
      fetch: async (api, _b, i) => (await readAll(api))[i],
      scanBank: async (api, _b, onName) => { (await readAll(api)).forEach((p, n) => onName(n, `${F.nameOf(p)}  (Group ${groupOf(p)})`)); },
      store: (_b, i, ctx, data) => storeMessage(i, data, ctx),
    },
  }],
  requests: [
    { label: 'Edit buffer', bytes: (ctx) => msg.getEdit(ctx), expect: (list) => list.some(F.isEdit), timeout: 3000 }, { label: 'All user patches', bytes: (ctx) => msg.getAll(ctx), expect: (list) => list.some(F.isAll), timeout: 8000 },
  ],
  fullDump: [{ request: 'All user patches', timeout: 8000, expect: (list) => list.some(F.isAll), seconds: 4 }, { request: 'Edit buffer', expect: (list) => list.some(F.isEdit), seconds: 1 }],
  midiNotes: [
    'SysEx F0 52 <channel - 1> 01 <message> ... F7. Rx SysEX and Tx SysEX must be ON on the page MIDI Setup.',
    'Program change n selects patch n + 1 of the bank, or of the User map, but only a patch of the Group of the unit.',
    'With Rx MIDI Edit ON, the unit takes NRPN (CC 99, 98, 6, 38, 96, 97) for its settings. The editor does not need it: it sends the whole patch.',
    'Real time modulation follows MIDI only with Modulation ON on the page MIDI Setup.',
  ],
};
export const _test = { undo, storesOf, beforeWrite, afterSend, putBack, rewriteOnSend, patchParams, simulate, toCommon, fromCommon, readAll, readEdit };
