// Headrush rig, block and setlist files (.rig, .block, .setlist): opened, changed value by value, saved. They are JSON text; the settings of a rig or a block
// are JSON again, inside "content". What this editor does not know stays as it is. docs/devices/headrush.md.
import * as T from './headrush-rig-table.js';

export const KINDS = ['rig', 'block', 'setlist'], SLOTS = 11, EMPTY = 'Empty Slot', NONE = 'Unassigned', NAME_MAX = 22;
const FIXED = ['Chain', 'Mix', 'Rig', 'Input', 'Output'], obj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x), has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** "Amp 2" is the second amp: the same settings as "Amp". */
export const baseOf = (name) => name.replace(/ 2$/, '');
const slotKeys = Array.from({ length: SLOTS }, (_, i) => `ModuleType${i + 1}`);

export const fileKind = (name) => KINDS.find((k) => String(name).toLowerCase().endsWith(`.${k}`)) ?? null;

export function openFile(text, fileName) {
  const kind = fileKind(fileName), src = String(text).replace(/^\uFEFF/, ''); let doc;
  if (!kind) throw new Error('This is not a .rig, .block or .setlist file.');
  try { doc = JSON.parse(src); } catch { throw new Error('The text of this file is not JSON, so it is not a file of a Headrush unit, or it is damaged.'); }
  if (!obj(doc)) throw new Error('This file has no data of a Headrush unit.');
  const f = { kind, name: String(fileName).slice(0, -kind.length - 1), text, doc, inner: null, changed: false };
  if (kind === 'setlist') { if (!Array.isArray(doc.rigs)) throw new Error('This setlist file has no list of rigs.'); return f; }
  if (typeof doc.content === 'string') { try { f.inner = JSON.parse(doc.content); } catch { throw new Error('The settings in this file are damaged.'); } } else f.inner = doc.content;
  if (!obj(f.inner) || !obj(f.inner.data)) throw new Error(`This ${kind} file has no settings.`);
  if (kind === 'rig' ? !obj(patchOf(f)?.children?.Chain?.children) : !nodesOf(f).length) throw new Error(`This ${kind} file has no modules.`);
  return f;
}
/** The text of the file. Without a change it is the text that was opened. */
export function saveFile(f) {
  if (!f.changed) return f.text; if (!f.inner) return JSON.stringify(f.doc);
  return JSON.stringify({ ...f.doc, content: typeof f.doc.content === 'string' ? JSON.stringify(f.inner) : f.inner });
}

const patchOf = (f) => f.inner?.data?.Patch;
/** The modules of a rig or a block that have settings: [name, node], in the order of the chain, then the fixed ones. */
export function nodesOf(f) {
  const all = f.kind === 'rig' ? patchOf(f)?.children ?? {} : f.inner.data, good = Object.keys(all).filter((k) => obj(all[k]?.children)); if (f.kind !== 'rig') return good.map((k) => [k, all[k]]);
  const at = (k) => { const i = slotsOf(f).indexOf(k), j = FIXED.indexOf(k); return i >= 0 ? i : j >= 0 ? 50 + j : 40; }; return good.sort((a, b) => at(a) - at(b)).map((k) => [k, all[k]]);
}
export const nodeOf = (f, name) => nodesOf(f).find(([k]) => k === name)?.[1] ?? null;

// ------------------------------------------------------------------ the settings of a module
const SYNC = { Rate: 'Sync', Delay: 'Sync', LFORate: 'LFOSync', TremSpeed: 'TremSync', TremSpeed2: 'TremSync' };
/** The setting that follows the tempo when this switch is on (the panner: its rate, not its delay). */
const followers = (c, key) => Object.keys(SYNC).filter((k) => SYNC[k] === key && c[k] && !(k === 'Delay' && c.Rate));
const list = (rows, suffix = '') => rows.map(([key, label, spec]) => ({ key: key + suffix, label: (label || key) + (suffix ? ' 2' : ''), spec }));

function ampFields(c) {
  const out = [], of = (key) => T.AMP.find((a) => a[0] === key)?.[2];
  for (const sfx of c.Doubling?.state ? ['', '2'] : ['']) {
    out.push({ key: `Type${sfx}`, label: `Model${sfx ? ' 2' : ''}`, spec: ['e', T.AMPS.map((a) => a[0]), 0] }); const known = T.AMPS.find((a) => a[0] === c[`Type${sfx}`]?.string)?.[1] ?? T.AMP.map((a) => [a[0], a[1] || a[0]]);
    for (const [key, label] of known) { const one = key === 'TremSync' || key === 'Tremolo'; if (!one || !sfx) out.push({ key: one ? key : key + sfx, label: label + (sfx ? ' 2' : ''), spec: of(key) }); }
  }
  return [...out, { key: 'Doubling', label: 'Two amps', spec: ['b'] }];
}
function allFields(name, c) {
  const b = baseOf(name), two = c.Doubling?.state;
  if (b === 'Amp') return ampFields(c);
  if (b === 'Cab') return [...list(T.CAB), ...(two ? list(T.CAB.filter((r) => r[0] !== 'AmpCompGain'), '2') : []), { key: 'Doubling', label: 'Two cabs', spec: ['b'] }];
  if (b === 'Chain') return list([...T.CHAIN, ...T.MIX]);
  const own = { Mix: T.MIX, Rig: T.RIG, Input: T.INPUT, Output: T.OUTPUT, 'FX-Loop': T.LOOP }[b]; return list(own ?? T.MODULES[b] ?? []);
}
/** What the page shows of a module: { key, label, spec }, only what the file holds. A setting that follows the tempo has the list of notes. */
export function fieldsOf(name, node) {
  const c = node.children;
  return allFields(name, c).filter((x) => has(c, x.key) && x.spec).map((x) => (SYNC[x.key] && c[SYNC[x.key]]?.state && followers(c, SYNC[x.key]).includes(x.key) ? { ...x, spec: ['e', T.NOTES, 10], note: true } : x));
}
/** Settings in the file that the table does not know, as text. */
export function unknownOf(name, node) {
  const c = node.children, known = new Set([...allFields(name, c).map((x) => x.key), 'On', 'Colour', 'PresetName', 'PresetName2', 'DoubleStates', ...(name === 'Chain' ? slotKeys : [])]);
  if (['Amp', 'Cab'].includes(baseOf(name))) return []; return Object.keys(c).filter((k) => !known.has(k)).map((k) => [k, String(c[k].string ?? c[k].value ?? c[k].state ?? '')]);
}
const typed = (v) => (typeof v === 'number' ? { type: 0, value: v } : typeof v === 'boolean' ? { type: 1, state: v } : { type: 4, string: v });
export const valueOf = (cell) => (cell ? cell.string ?? cell.value ?? cell.state : undefined);
/** One value. Its own kind stays (a name is text of another kind than a choice). The tempo switch changes the kind of what follows it. */
export function setValue(f, name, key, v) {
  const node = nodeOf(f, name), c = node?.children; if (!c || !has(c, key)) return false; const old = c[key]; if (valueOf(old) === v) return false;
  c[key] = typeof v === 'string' && old.string !== undefined ? { ...old, string: v } : typeof v === 'number' && old.value !== undefined ? { ...old, value: v } : typeof v === 'boolean' && old.state !== undefined ? { ...old, state: v } : typed(v);
  if (typeof v === 'boolean') for (const k of followers(c, key)) c[k] = typed(v ? '1/4' : allFields(name, c).find((x) => x.key === k)?.spec[5] ?? 1);
  f.changed = true; return true;
}

// ------------------------------------------------------------------ the chain
export const slotsOf = (f) => slotKeys.map((k) => patchOf(f).children.Chain.children[k]?.string ?? EMPTY);
/** The modules that a slot can hold: those with settings in this rig. */
export const slotChoices = (f) => [EMPTY, ...Object.keys(patchOf(f).children).filter((k) => !FIXED.includes(k))];
/** Puts a module in a slot. A module is in the chain once: if it stands elsewhere, the two change places. */
export function setSlot(f, i, name) {
  const c = patchOf(f).children.Chain.children, now = slotsOf(f), was = now[i], from = name === EMPTY ? -1 : now.indexOf(name); if (was === name || !c[slotKeys[i]]) return false;
  c[slotKeys[i]] = { ...c[slotKeys[i]], string: name }; if (from >= 0) c[slotKeys[from]] = { ...c[slotKeys[from]], string: was }; f.changed = true; return true;
}
/** The settings of a block file into a rig: over the module of its kind, or as a new module in the first empty slot. Answers what it did, or null. */
export function putBlock(f, block) {
  const [name, node] = nodesOf(block)[0], p = patchOf(f), copy = JSON.parse(JSON.stringify(node)); if (FIXED.includes(name)) return null;
  if (p.children[name]) { p.children[name] = copy; f.changed = true; return { name, slot: slotsOf(f).indexOf(name), fresh: false }; }
  const slot = slotsOf(f).indexOf(EMPTY), key = slotKeys[slot]; if (slot < 0 || !p.children.Chain.children[key]) return null;
  p.children[name] = copy; if (Array.isArray(p.childorder)) p.childorder.push(name); p.children.Chain.children[key] = { ...p.children.Chain.children[key], string: name }; f.changed = true; return { name, slot, fresh: true };
}

// ------------------------------------------------------------------ what the switches and pedals move
export const ASSIGN = [['FootSwitch', 'Footswitch', 8, 'Operation'], ['RigEncoder', 'Knob', 3, 'Param'], ['Pedal1', 'Pedal A', 4, 'Param'], ['Pedal2', 'Pedal B', 4, 'Param']];
const partOf = (f, part) => f.inner?.[part]?.data?.[part]?.children;
/** The rows of one part: { i, module, target, min, max, mode }. */
export function assignsOf(f, part) {
  const c = partOf(f, part), a = ASSIGN.find((x) => x[0] === part); if (!c) return [];
  return Array.from({ length: a[2] }, (_, k) => k + 1).filter((i) => c[`Module${i}`] && c[a[3] + i]).map((i) => ({ i, module: c[`Module${i}`].string, target: c[a[3] + i].string, min: c[`Min${i}`]?.value, max: c[`Max${i}`]?.value, mode: c[`Mode${i}`]?.state }));
}
export const assignModules = (f, part) => [NONE, ...slotsOf(f).filter((k) => k !== EMPTY), ...(part === 'FootSwitch' ? [] : ['Mix', 'Input', 'Output'])];
/** The names of what can be moved in a module, as the unit writes them. */
export function targetsOf(f, part, module) {
  if (module === NONE) return ['']; const node = module === 'Mix' ? nodeOf(f, 'Mix') ?? nodeOf(f, 'Chain') : nodeOf(f, module); if (!node) return [];
  const sw = part === 'FootSwitch', rows = module === 'Mix' ? list(T.MIX).filter((x) => has(node.children, x.key)) : fieldsOf(module, node);
  const out = rows.filter((x) => x.key !== 'Doubling' && x.spec[0] !== 's' && (sw ? x.spec[0] === 'b' : !x.key.startsWith('Type'))).map((x) => (x.key === 'RigWidth' ? 'RigWidth' : x.label)); return sw ? ['On', ...out] : out;
}
export function setAssign(f, part, i, what, v) {
  const c = partOf(f, part), name = ASSIGN.find((x) => x[0] === part)[3], key = what === 'module' ? `Module${i}` : what === 'target' ? name + i : `${what[0].toUpperCase()}${what.slice(1)}${i}`; if (!c?.[key] || valueOf(c[key]) === v) return false;
  const field = typeof v === 'string' ? 'string' : typeof v === 'number' ? 'value' : 'state'; c[key] = { ...c[key], [field]: v }; if (what === 'module') c[name + i] = { ...c[name + i], string: targetsOf(f, part, v)[0] ?? '' }; f.changed = true; return true;
}
export const flagOf = (f, part, key) => partOf(f, part)?.[key];
export function setFlag(f, part, key, v) { const c = partOf(f, part); if (!c?.[key] || valueOf(c[key]) === v) return false; c[key] = typeof v === 'string' ? { ...c[key], string: v } : { ...c[key], state: v }; f.changed = true; return true; }

// ------------------------------------------------------------------ names and setlists
export const cleanName = (t) => String(t).replace(/[^ -~]|[\\/:*?"<>|]/g, '').trim().slice(0, NAME_MAX);
/** The unit takes the name of a file. A rig holds its name inside too. */
export function rename(f, text) { const n = cleanName(text); if (!n || n === f.name) return false; f.name = n; if (f.kind === 'rig' && nodeOf(f, 'Rig')?.children.PresetName) setValue(f, 'Rig', 'PresetName', n); return true; }
export const setlistRows = (f) => f.doc.rigs.map((r, i) => String((Array.isArray(f.doc.rig_names) ? f.doc.rig_names[i] : null) || (typeof r === 'string' && r ? r : 'Empty')));
export function moveRig(f, i, by) {
  const j = i + by, { rigs, rig_names: names } = f.doc; if (j < 0 || j >= rigs.length) return false; const both = [rigs, ...(Array.isArray(names) && names.length === rigs.length ? [names] : [])];
  if (Array.isArray(names) && both.length < 2) return false; for (const l of both) [l[i], l[j]] = [l[j], l[i]]; f.changed = true; return true;
}

// ------------------------------------------------------------------ a rig of our own, for the demo and the tests
export function newNode(name) {
  const c = {}, start = (s) => (s[0] === 'b' ? { type: 1, state: false } : s[0] === 'e' ? { type: 4, string: s[1][s[2]] } : s[0] === 's' ? { type: 8, string: '' } : { type: 0, value: s[5] });
  const b = baseOf(name), rows = b === 'Amp' ? [['Type', 0, ['e', T.AMPS.map((a) => a[0]), 0]], ...T.AMP] : b === 'Cab' ? T.CAB : b === 'Chain' ? [...T.CHAIN, ...T.MIX] : { Rig: T.RIG, Input: T.INPUT, Output: T.OUTPUT }[b] ?? T.MODULES[b];
  c.PresetName = { type: 8, string: '' }; if (!FIXED.includes(name)) { c.On = { type: 1, state: true }; c.Colour = { type: 4, string: 'Blue' }; } for (const [key, , spec] of rows) c[key] = start(spec);
  if (b === 'Amp' || b === 'Cab') { for (const [key, , spec] of rows) if (!['TremSync', 'Tremolo', 'AmpCompGain'].includes(key)) c[`${key}2`] = start(spec); c.Doubling = { type: 1, state: false }; }
  return { childorder: Object.keys(c), children: c, type: 'Node' };
}
export function newRig(name, modules) {
  const chain = newNode('Chain'), info = { version: '1.0.9' }, wrap = (part, c) => ({ data: { [part]: { childorder: Object.keys(c), children: c } }, info }), kids = { Chain: chain, Rig: newNode('Rig'), Input: newNode('Input'), Output: newNode('Output') };
  slotKeys.forEach((k, i) => { chain.children[k] = { type: 4, string: modules[i] ?? EMPTY }; chain.childorder.push(k); }); for (const m of modules) kids[m] = newNode(m); kids.Rig.children.PresetName.string = name;
  const inner = { data: { Patch: { childorder: Object.keys(kids), children: kids } }, info };
  for (const [part, , n, target] of ASSIGN) { const c = {}; for (let i = 1; i <= n; i++) { c[`Module${i}`] = { type: 8, string: NONE }; c[target + i] = { type: 8, string: '' }; if (part === 'FootSwitch') c[`Mode${i}`] = { type: 1, state: false }; else if (part !== 'RigEncoder') { c[`Min${i}`] = { type: 0, value: 0 }; c[`Max${i}`] = { type: 0, value: 100 }; } } if (part === 'FootSwitch') c.AutoAssignments = { type: 1, state: true }; if (part === 'Pedal1') c.PedalMode = { type: 4, string: 'Classic' }; inner[part] = wrap(part, c); }
  return openFile(JSON.stringify({ id: '', author: '', color: 1, readonly: false, order: 0, content: JSON.stringify(inner), created_at: 0 }), `${name}.rig`);
}
