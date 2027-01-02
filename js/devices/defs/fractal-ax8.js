// Fractal Audio AX8: the preset being played with its grid, blocks, scenes and modifiers, the 512 stored presets and the two global EQs. Read from
// the AX8's own program 10.01 and checked against it in an emulator (docs/devices/fractal-ax8.md); no unit was tried. Messages:
// F0 00 01 74 08 <command> .. <sum> F7.

import { ask } from './akai-sampler-common.js';
import * as F from './fractal-ax8-format.js';
import { ax8Translator } from './fractal-ax8-translate.js';

const { range, word, put, byId, AT, SCENES, WORDS, PRESETS, TOP, MOD } = F, N = 'AX8', HEAD = [0xf0, 0x00, 0x01, 0x74, 0x08], U8 = (l) => Uint8Array.from(l);
export const CMD = { globals: 0x01, value: 0x02, dump: 0x03, place: 0x05, cable: 0x06, modifier: 0x07, version: 0x08, name: 0x09, used: 0x0e, nameIs: 0x0f, bypass: 0x11, number: 0x14, presetName: 0x15, select: 0x3c, scene: 0x29, midi: 0x45, answer: 0x64, block: 0x1f, head: 0x74, words: 0x75, tail: 0x76, start: 0x77, part: 0x78, end: 0x79 };
const PART = 64, PARTS = WORDS / PART, HERE = [0x7f, 0], BANKS = PRESETS / 8, GLOBAL = 1;
const two = (v) => [v & 127, (v >> 7) & 127], three = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 3], from2 = (b, i) => b[i] | (b[i + 1] << 7), from3 = (b, i) => (b[i] | (b[i + 1] << 7) | (b[i + 2] << 14)) & 0xffff;
const sum = (b) => b.reduce((a, v) => a ^ v, 0) & 127;
export const msg = (...data) => { const b = [...HEAD, ...data]; return U8([...b, sum(b), 0xf7]); };
const isUnit = (b) => b?.length > 7 && b[b.length - 1] === 0xf7 && HEAD.every((x, i) => b[i] === x);
/** { cmd, data } of a message with the right check sum, or null. */
export const read = (b) => { if (!isUnit(b)) return null; const l = Array.from(b), at = l.length - 2; return sum(l.slice(0, at)) === l[at] ? { cmd: l[5], data: l.slice(6, at) } : null; };
const presetNo = (bank, i) => 8 * bank + i, highLow = (n) => [n >> 7, n & 127], presetLabel = (n) => String(n + 1).padStart(3, '0');
const placeName = (x) => (x[0] === HERE[0] ? 'preset being played' : `preset ${presetLabel(8 * x[0] + x[1])}`);

// ------------------------------------------------------------------ a preset as messages
/** The 66 messages of a preset; to: HERE or [bank, place]. */
export function dumpOf(d, to = HERE) {
  const out = [msg(CMD.start, ...to, 0, 0x20)]; let all = 0;
  for (let p = 0; p < PARTS; p++) { const w = range(PART).map((i) => word(d, p * PART + i)); for (const v of w) all ^= v; out.push(msg(CMD.part, PART, 0, ...w.flatMap(three))); }
  return [...out, msg(CMD.end, ...three(all))];
}
/** The image in a list of read() messages; null when something is missing or its sum is wrong. */
export function imageOf(list, scene = 0) {
  const d = new Uint8Array(F.SIZE), parts = list.filter((m) => m.cmd === CMD.part), end = list.find((m) => m.cmd === CMD.end); let i = 0, all = 0;
  for (const { data } of parts) for (let k = 2; k + 2 < data.length && i < WORDS; k += 3) { const v = from3(data, k); all ^= v; put(d, i++, v); }
  if (i !== WORDS || !end || from3(end.data, 0) !== all) return null;
  put(d, AT.now, scene); return F.tidyEnd(d);
}
const question = async (api, bytes, cmd, ok = () => true, ms = 2000) => {
  const b = await ask(api, bytes, (r) => { const m = read(r); return !!m && ((m.cmd === cmd && ok(m.data)) || (m.cmd === CMD.answer && m.data[0] === bytes[5] && !!m.data[1])); }, ms), m = b && read(b);
  if (!m) throw new Error(`The ${N} did not answer.`); if (m.cmd === CMD.answer) throw new Error(`The ${N} said no: ${CODES[m.data[1]] ?? `code ${m.data[1]}`}.`); return m.data;
};
const CODES = { 1: 'the message was damaged', 5: 'it does not know the message', 6: 'the preset has no such block', 7: 'no such setting', 12: 'a cable goes only to the next column', 13: 'no processor power left', 17: 'the message has the wrong length', 19: 'the preset was damaged on the way' };
const sceneOf = async (api) => (await question(api, msg(CMD.scene, 0x7f), CMD.scene))[0] & 7;
async function readPreset(api, n = null) {
  const r = await api.g.client.request(msg(CMD.dump, ...(n === null ? [0x7f, 0x7f] : highLow(n))), { collect: (_m, raw) => [CMD.start, CMD.part].includes(read(raw)?.cmd), match: (_m, raw) => read(raw)?.cmd === CMD.end, quiet: 2000, timeout: 4000 });
  const d = imageOf([...r.messages, r.end].map((m) => read(m.raw)).filter(Boolean)); if (!d) throw new Error('The preset came with an error: read it again'); return d;
}
const fetchHere = async (api) => { const d = await readPreset(api); put(d, AT.now, await sceneOf(api)); return d; };

// ------------------------------------------------------------------ the settings of the blocks
const MIX = /^(MIX|LEVEL|BALANCE|BYP(ASS)? MODE|GLOB(AL)? MIX|INPUT GAIN|OUTPUT LEVEL|INPUT SELECT|WIDTH|PAN|PAN L|PAN R|PAN LEFT|PAN RIGHT|LEVEL L|LEVEL R)$/;
const AMP_CARDS = [['Tone', [0, 1, 74, 2, 3, 4, 5, 20, 16, 39, 40, 45, 78, 54, 105, 106]], ['Tone stack', [34, 14, 8, 6, 7, 79, 71, 72, 73, 102, 10, 97]], ['Preamp', [69, 42, 48, 47, 66, 67, 80, 96, 111, 113, 91, 81]], ['EQ', [92, 110, 55, 56, 57, 58, 59, 60, 61, 62]], ['Power amp', [68, 24, 19, 36, 63, 88, 93, 98, 114, 25, 29, 31, 49, 77, 100, 35, 86, 87, 101, 33, 84, 85]], ['Transformer and speaker', [12, 13, 46, 51, 26, 27, 41, 43, 44, 50, 115, 116]], ['Output compressor', [109, 75, 76, 70, 99]]];
/** The card of a setting. */
function cardOf(code, k, label) {
  if (code === 'AMP') return AMP_CARDS.find(([, l]) => l.includes(k))?.[0] ?? 'Mix';
  if (code === 'OUT' || code === 'FXL') return /SCENE/.test(label) ? 'Level of each scene' : /\d$/.test(label) ? 'Rows' : 'Mix';
  if (code === 'CTL') return /^(LFO|ADSR)\d/.test(label) ? label.slice(0, label.search(/\d/) + 1).replace('LFO', 'LFO ').replace('ADSR', 'Envelope ') : /^ENVELOPE/.test(label) ? 'Envelope follower' : /^(SEQ|STAGE)/.test(label) ? 'Sequencer' : /^SCENE CTRL|^CTRL SW/.test(label) ? label.replace(/, .*/, '') : 'Tempo';
  if (code === 'PEQ') return /\d$/.test(label) ? `Band ${label.slice(-1)}` : 'Mix';
  if (code === 'GEQ') return /^BAND/.test(label) || k === 15 || k === 16 ? 'Bands' : 'Mix';
  if (code === 'SYN' && /^VOICE/.test(label)) return `Voice ${label[6]}`;
  if (code === 'PIT') { if (/^VOICE\d/.test(label)) return `Voice ${label[5]}`; if (/^STAGE|^REPEATS|^RUN|^AMPLITUDE|^PAN (SHAPE|ALPHA)/.test(label) || k === 58) return 'Arpeggiator'; if (/NOTE/.test(label)) return 'Own scale'; }
  if (code === 'MTD') { if (/^TAP\d/.test(label)) return 'Ten taps'; if (/ \d$| \d (RATE|TEMPO|DEPTH)$/.test(label)) return `Tap ${/\d/.exec(label)[0]}`; }
  if (/DUCKER/.test(label)) return 'Ducker'; if (MIX.test(label)) return 'Mix';
  if (code === 'DLY' || code === 'MTD') return /^(LFO|PHASE|MASTER (RATE|DEPTH))/.test(label) ? 'Modulation' : /^SWEEP|^STOP|^START|^RESON/.test(label) ? 'Sweep' : /CUT|SLOPE|FREQ|^Q|GAIN|BIT|DRIVE/.test(label) ? 'Filter' : 'Main';
  if (code === 'REV') return /^EARLY/.test(label) ? 'Early reflections' : /^LATE|ECHO|DIFFUSION/.test(label) ? 'Late reverb' : /SPRING/.test(label) ? 'Spring' : /FREQ|^Q|^GAIN/.test(label) ? 'EQ' : 'Main';
  if (code === 'CAB') return / L$| R$/.test(label) ? `Cabinet ${label.slice(-1)}` : 'Both';
  return /LFO|RATE|TEMPO|PHASE|^AUTO DEPTH/.test(label) && code !== 'DRV' ? 'Modulation' : 'Main';
}
/** Choices that change other settings on the unit: the block is read again after them. */
const REREAD = { AMP: [0, 34, 68, 69, 92], CAB: [0, 1, 2, 3, 4], DLY: [0, 1], PIT: [0, ...range(7).map((i) => i + 46)], MTD: [35, 79, 84, ...range(10).map((i) => i + 94)], CPR: [12], PHR: [0, 17], GEQ: [15] }, rereads = (code, k) => (REREAD[code] ?? [0]).includes(k) && code !== 'OUT' && code !== 'CTL' && code !== 'NGT' && !(code === 'LPR' || code === 'ROT' || code === 'GTE' || code === 'RNG' || code === 'VOL' || code === 'SYN' || code === 'FRM' || code === 'ENH' || code === 'FXL' || code === 'PEQ');
/** The number that stands for the choice of X or Y. */
const HALF = 255;
const askBlock = (id) => msg(CMD.block, ...two(id)), setValue = (id, k, v) => msg(CMD.value, ...two(id), ...two(k), ...three(v), 1);
const HELP = { 'BYPASS MODE': 'What still sounds while the block is bypassed', 'BYP MODE': 'What still sounds while the block is bypassed', 'GLOBAL MIX': 'On: the global mix setting of the unit changes this mix', 'GLOB MIX': 'On: the global mix setting of the unit changes this mix', 'FEEDBACK SEND': 'After which tap the feedback leaves', 'FEEDBACK RETURN': 'Before which tap the feedback comes back', 'DELAY TIME': 'The time of all ten taps' };
const typed = (code, k) => (t) => { const n = Number.parseFloat(String(t).replace(',', '.')); return Number.isNaN(n) ? NaN : F.byText(code, k, /\dk\b/i.test(t) ? 1000 * n : n); };
const sectionOf = (b) => `b${b.id}`, here = (d, id) => !!F.find(d, id);
function settingsOf(b) {
  const out = [], section = sectionOf(b), hidden = (d) => !here(d, b.id);
  if (b.scenes) {
    out.push({ key: `b${b.id}.on`, label: 'Block', section, group: 'State in this scene', size: 2, min: 0, max: 1, options: [[0, 'Bypassed'], [1, 'On']], control: 'switch', get: (d) => 1 - F.bypassed(d, b.id), set: (d, v) => F.setFlag(d, b.id, 8 + F.sceneNow(d), !v), dynamic: (d) => ({ hidden: hidden(d) }), send: (v) => msg(CMD.bypass, ...two(b.id), 1 - v, 1) });
    if (b.xy) out.push({ key: `b${b.id}.xy`, label: 'Settings', section, group: 'State in this scene', size: 2, min: 0, max: 1, options: [[0, 'X'], [1, 'Y']], control: 'switch', relayout: true, help: 'The block holds two sets of settings; each scene plays one', get: (d) => F.isY(d, b.id), set: (d, v) => F.setFlag(d, b.id, F.sceneNow(d), v), dynamic: (d) => ({ hidden: hidden(d) }), send: (v) => setValue(b.id, HALF, v) });
  }
  b.table.forEach((r, k) => {
    const s = F.span(b.code, k), label = r ? r[0] : s ? 'DELAY TIME' : null; if (!s || label === null) return;
    const gate = F.gateOf(b.code, k), gates = F.opensPages(b.code, k), again = rereads(b.code, k), cell = F.kindOf(r?.[1] ?? 0) === 12;
    out.push({
      key: `b${b.id}.${k}`, label, section, group: cardOf(b.code, k, label), size: 2, min: s.min, max: s.max, ...(s.list ? { options: s.list.slice(s.min, s.max + 1).map((t, i) => [s.min + i, t]), control: cell ? 'switch' : 'list' } : { format: (v) => F.textOf(b.code, k, v), parse: typed(b.code, k) }),
      ...(HELP[label] ? { help: HELP[label] } : {}), ...(gates ? { relayout: true } : {}), get: (d) => Math.max(s.min, Math.min(s.max, F.raw(d, b.id, k))), set: (d, v) => F.setRaw(d, b.id, k, v),
      dynamic: (d) => ({ hidden: F.placeOf(d, b.id, k) < 0 || (!!gate && !gate[1].has(F.raw(d, b.id, gate[0]))) }), send: (v) => (again ? [setValue(b.id, k, v), askBlock(b.id)] : setValue(b.id, k, v)),
    });
  });
  return out;
}

// ------------------------------------------------------------------ preset, grid, scenes, pedals
const NO_PC = 128, onOff = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, PLACES = [[0, 'Empty'], [F.SHUNT_CHOICE, 'Shunt'], ...F.PLACEABLE.map((b) => [b.id, b.name])], masks = range(16).map((m) => [m, m ? range(4).filter((r) => m & (1 << r)).map((r) => r + 1).join(' + ') : 'None']);
const main = [
  { key: 'scene', label: 'Scene', section: 'main', group: 'Preset', size: 2, min: 0, max: 7, control: 'list', options: range(SCENES).map((i) => [i, `Scene ${i + 1}`]), relayout: true, help: 'The page shows what this scene plays', get: F.sceneNow, set: (d, v) => put(d, AT.now, v), send: (v) => msg(CMD.scene, v) },
  { key: 'start', label: 'Scene at the start', section: 'main', group: 'Preset', size: 2, min: 0, max: 8, control: 'list', options: [...range(SCENES).map((i) => [i, `Scene ${i + 1}`]), [8, 'The scene being played']], help: 'The scene when the preset is chosen. Goes out with Send', get: (d) => Math.min(8, word(d, AT.scene)), set: (d, v) => put(d, AT.scene, v) },
];
const grid = range(F.COLUMNS).flatMap((c) => range(F.ROWS).flatMap((r) => {
  const i = F.ROWS * c + r;
  return [
    { key: `c${i}`, label: `Row ${r + 1}`, section: 'grid', group: `Column ${c + 1}`, size: 2, min: 0, max: 255, control: 'list', options: PLACES, relayout: true, get: (d) => F.cellChoice(d, i), set: (d, v) => F.setCell(d, i, v), send: (v, _ctx, d) => [msg(CMD.place, ...two(F.cell(d, i)), i), ...(v > F.SHUNT_CHOICE ? [askBlock(v)] : [])] },
    ...(c ? [{ key: `w${i}`, label: `Row ${r + 1} from rows`, section: 'grid', group: 'Cables', size: 2, min: 0, max: 15, control: 'list', options: masks, get: (d) => F.cables(d, i), set: (d, v) => range(F.ROWS).forEach((k) => F.setCable(d, i - r - F.ROWS + k, i, (v >> k) & 1)), dynamic: (d) => { const filled = range(F.ROWS).reduce((m, k) => m | (F.cell(d, i - r - F.ROWS + k) ? 1 << k : 0), 0); return { hidden: !F.cell(d, i), options: masks.filter(([m]) => !(m & ~filled)) }; }, send: (_v, _ctx, d) => range(F.ROWS).filter((k) => F.cell(d, i - r - F.ROWS + k)).map((k) => msg(CMD.cable, i - r - F.ROWS + k, i, F.cabled(d, i - r - F.ROWS + k, i))) }] : []),
  ];
}));
const withScenes = F.PLACEABLE.filter((b) => b.scenes);
const now = (d, s) => s === F.sceneNow(d);
const scenes = [
  ...withScenes.flatMap((b) => range(SCENES).map((s) => ({ key: `on${b.id}.${s}`, label: `Scene ${s + 1}`, section: 'scenes', group: 'On in each scene', size: 2, min: 0, max: 1, ...onOff, get: (d) => 1 - F.bypassed(d, b.id, s), set: (d, v) => F.setFlag(d, b.id, 8 + s, !v), dynamic: (d) => ({ hidden: !here(d, b.id) }), send: (v, _ctx, d) => (now(d, s) ? msg(CMD.bypass, ...two(b.id), 1 - v, 1) : null) }))),
  ...withScenes.filter((b) => b.xy).flatMap((b) => range(SCENES).map((s) => ({ key: `xy${b.id}.${s}`, label: `Scene ${s + 1}`, section: 'scenes', group: 'X or Y in each scene', size: 2, min: 0, max: 1, options: [[0, 'X'], [1, 'Y']], control: 'switch', get: (d) => F.isY(d, b.id, s), set: (d, v) => F.setFlag(d, b.id, s, v), dynamic: (d) => ({ hidden: !here(d, b.id) }), send: (v, _ctx, d) => (now(d, s) ? setValue(b.id, HALF, v) : null) }))),
];
const midiItem = (index, item, v) => msg(CMD.midi, 1, index, item, 0, ...two(v));
const pedals = [
  ...range(SCENES).flatMap((i) => [
    { key: `fs${i}`, label: 'Block', section: 'pedals', group: `Footswitch ${i + 1}`, size: 2, min: 0, max: 255, control: 'list', options: PLACES.filter(([v]) => v !== F.SHUNT_CHOICE).map(([v, t]) => [v, v ? t : 'None']), help: 'Goes out with Send', get: (d) => word(d, AT.foot + 2 * i), set: (d, v) => put(d, AT.foot + 2 * i, v), dynamic: (d) => ({ options: PLACES.filter(([v]) => v !== F.SHUNT_CHOICE && (!v || here(d, v) || v === word(d, AT.foot + 2 * i))).map(([v, t]) => [v, v ? t : 'None']) }) },
    { key: `fm${i}`, label: 'Switch', section: 'pedals', group: `Footswitch ${i + 1}`, size: 2, min: 0, max: 1, options: [[0, 'Latching'], [1, 'Momentary']], control: 'switch', get: (d) => word(d, AT.mode + i) & 1, set: (d, v) => put(d, AT.mode + i, v), send: (v) => midiItem(0, 2 + i, v) },
  ]),
  ...range(SCENES).flatMap((i) => [
    { key: `pc${i}`, label: 'Program change', section: 'pedals', group: `MIDI of scene ${i + 1}`, size: 2, min: 0, max: NO_PC, control: 'list', options: [[NO_PC, 'Off'], ...range(128).map((n) => [n, String(n)])], help: 'Sent from MIDI OUT when the scene is chosen', get: (d) => Math.min(NO_PC, word(d, AT.pc + i)), set: (d, v) => put(d, AT.pc + i, v === NO_PC ? F.NO_PROGRAM : v), send: (v) => midiItem(i, 0, v === NO_PC ? 0x3fff : v) },
    { key: `ch${i}`, label: 'Channel', section: 'pedals', group: `MIDI of scene ${i + 1}`, size: 2, min: 1, max: 16, control: 'list', options: range(16).map((n) => [n + 1, String(n + 1)]), get: (d) => Math.max(1, Math.min(16, word(d, AT.channel + i))), set: (d, v) => put(d, AT.channel + i, v), send: (v) => midiItem(i, 1, v) },
  ]),
];

// ------------------------------------------------------------------ modifiers
const targetNo = (id, k) => 256 * id + k + 1, blockOf = (t) => (t - 1) >> 8, paramOf = (t) => (t - 1) & 255, NO_TARGET = 0;
const targetName = (t) => { const b = byId.get(blockOf(t)); return b ? `${b.name}: ${b.table[paramOf(t)]?.[0] ?? `setting ${paramOf(t)}`}` : `Block ${blockOf(t)}`; };
/** Amounts that can move: no lists, no switches. */
const CAN_MOVE = new Map(F.PLACEABLE.map((b) => [b.id, range(b.n).filter((k) => b.table[k]?.[0] && !F.span(b.code, k).list && F.kindOf(b.table[k][1]) >= 3 && F.kindOf(b.table[k][1]) <= 8).map((k) => targetNo(b.id, k))]));
const ALL_TARGETS = [[NO_TARGET, 'None'], ...[...CAN_MOVE.values()].flat().map((t) => [t, targetName(t)])];
const targetOf = (d, n) => (F.modOf(d, n) ? targetNo(F.modRaw(d, n, MOD.block), F.modRaw(d, n, MOD.param)) : NO_TARGET);
const before = new WeakMap(); // data -> [modifier, its target before the last change]: the unit must let go of the old one
const modMsg = (t, field, v) => msg(CMD.modifier, ...two(blockOf(t)), ...two(paramOf(t)), ...two(field), ...three(v), 1), FIELDS = Object.values(MOD).filter((f) => f !== MOD.block && f !== MOD.param);
function setTarget(d, n, t) {
  const was = targetOf(d, n); before.set(d, [n, was]); if (was === t) return;
  if (!t) { F.dropMod(d, n); return; }
  if (F.modNumbers.some((m) => m !== n && targetOf(d, m) === t)) return; // one modifier for a setting
  if (was) { F.setMod(d, n, MOD.block, blockOf(t)); F.setMod(d, n, MOD.param, paramOf(t)); } else F.addMod(d, n, blockOf(t), paramOf(t));
}
const sendTarget = (n) => (t, _ctx, d, from) => { const was = from ? targetOf(from, n) : before.get(d)?.[0] === n ? before.get(d)[1] : NO_TARGET; return [...(was && was !== t ? [modMsg(was, MOD.source, 0)] : []), ...(t ? FIELDS.map((f) => modMsg(t, f, F.modRaw(d, n, f))) : [])]; };
/** A target's range is written as the values of that setting. */
const rangeText = (d, n) => { const id = F.modRaw(d, n, MOD.block), k = F.modRaw(d, n, MOD.param), b = byId.get(id), r = b?.table[k], kind = r ? F.kindOf(r[1]) : 0; return b && kind >= 3 && kind <= 8 ? { format: (v) => F.textOf(b.code, k, v), parse: typed(b.code, k) } : {}; };
const modField = (n, label, f, more) => ({ key: `m${n}.${f}`, label, section: 'mods', group: `Modifier ${n}`, size: 2, min: 0, max: TOP, get: (d) => F.modRaw(d, n, f), set: (d, v) => F.setMod(d, n, f, v), ...more, dynamic: (d) => ({ hidden: !F.modOf(d, n), ...(more.range && F.modOf(d, n) ? rangeText(d, n) : {}) }), send: (v, _ctx, d) => modMsg(targetOf(d, n), f, v) });
const modifiers = F.modNumbers.flatMap((n) => [
  { key: `m${n}.t`, label: 'Changes', section: 'mods', group: `Modifier ${n}`, size: 2, min: 0, max: 65535, control: 'list', options: ALL_TARGETS, relayout: true, get: (d) => targetOf(d, n), set: (d, t) => setTarget(d, n, t), dynamic: (d) => { const own = targetOf(d, n), used = new Set(F.modNumbers.map((m) => targetOf(d, m))), list = [...CAN_MOVE].filter(([id]) => here(d, id)).flatMap(([, l]) => l).filter((t) => t === own || !used.has(t)); return { options: [[NO_TARGET, 'None'], ...(own && !list.includes(own) ? [own] : []).concat(list).map((t) => [t, targetName(t)])] }; }, send: sendTarget(n) },
  modField(n, 'Source', MOD.source, { max: F.SOURCES.length - 1, min: 1, control: 'list', options: F.SOURCES.map((t, i) => [i, t]).slice(1), help: 'The external sources get their controllers in the setup of the unit' }),
  modField(n, 'Minimum', MOD.min, { range: true, format: F.modText.percent }), modField(n, 'Maximum', MOD.max, { range: true, format: F.modText.percent }),
  ...[['Start', MOD.start], ['Middle', MOD.mid], ['End', MOD.end], ['Slope', MOD.slope]].map(([l, f]) => modField(n, l, f, { format: F.modText.percent })),
  modField(n, 'Damping', MOD.damp, { format: F.modText.damp }), modField(n, 'Scale', MOD.scale, { format: F.modText.scale, help: 'Multiplies the source' }), modField(n, 'Offset', MOD.offset, { format: F.modText.offset }),
  modField(n, 'Auto engage', MOD.auto, { max: F.AUTO.length - 1, control: 'list', options: F.AUTO.map((t, i) => [i, t]), help: 'Switches the block on when the source moves' }), modField(n, 'Off value', MOD.off, { format: F.modText.off, help: 'Where auto engage switches the block off' }), modField(n, 'PC reset', MOD.reset, { max: 1, ...onOff, help: 'A new preset starts the source again' }),
]);
const params = [...main, ...grid, ...scenes, ...pedals, ...modifiers, ...[...byId.values()].flatMap(settingsOf)];

// ------------------------------------------------------------------ the picture of the grid
const SVG = 'http://www.w3.org/2000/svg';
function drawGrid({ data: d }) {
  const w = 48, h = 40, gx = 8, gy = 8, W = F.COLUMNS * (w + gx) + gx, H = F.ROWS * (h + gy) + gy, svg = document.createElementNS(SVG, 'svg'), el = (tag, a, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); if (text) e.textContent = text; svg.append(e); };
  for (const [k, v] of Object.entries({ viewBox: `0 0 ${W} ${H}`, width: W, role: 'img', 'aria-label': 'The blocks on the grid and their cables' })) svg.setAttribute(k, String(v));
  const x = (i) => gx + Math.floor(i / F.ROWS) * (w + gx), y = (i) => gy + (i % F.ROWS) * (h + gy);
  for (const i of range(F.CELLS)) for (const r of range(F.ROWS)) if ((F.cables(d, i) >> r) & 1) { const from = i - (i % F.ROWS) - F.ROWS + r; if (from >= 0) el('line', { x1: x(from) + w, y1: y(from) + h / 2, x2: x(i), y2: y(i) + h / 2, stroke: 'currentColor', 'stroke-width': 1.5 }); }
  for (const i of range(F.CELLS)) {
    const c = F.cell(d, i), b = byId.get(c), off = b && F.bypassed(d, c);
    if (!c) { el('rect', { x: x(i), y: y(i), width: w, height: h, rx: 4, fill: 'none', stroke: 'currentColor', opacity: 0.2 }); continue; }
    if (!b) { el('line', { x1: x(i), y1: y(i) + h / 2, x2: x(i) + w, y2: y(i) + h / 2, stroke: 'currentColor', 'stroke-width': 1.5 }); continue; }
    el('rect', { x: x(i), y: y(i), width: w, height: h, rx: 4, fill: 'none', stroke: 'currentColor', ...(off ? { 'stroke-dasharray': '4 3' } : {}) });
    const at = b.name.search(/[ /](?=[a-zA-Z])/), lines = at < 0 ? [b.name] : [b.name.slice(0, at + 1).trim(), b.name.slice(at + 1)], mid = x(i) + w / 2, top = y(i) + (lines.length > 1 ? 13 : 18);
    lines.forEach((t, n) => el('text', { x: mid, y: top + 10 * n, 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor', ...(t.length > 7 ? { textLength: w - 4, lengthAdjust: 'spacingAndGlyphs' } : {}) }, t));
    if (b.xy) el('text', { x: mid, y: y(i) + 35, 'text-anchor': 'middle', 'font-size': 8, fill: 'currentColor' }, F.isY(d, c) ? 'Y' : 'X');
  }
  return svg;
}

// ------------------------------------------------------------------ what the unit says by itself
let coming = null; // the block whose settings are on their way: { id, at }
function receive(bytes, d) {
  const m = read(bytes); if (!m) return null; const x = m.data;
  if (m.cmd === CMD.scene && x.length === 1 && x[0] < SCENES) { if (F.sceneNow(d) === x[0]) return null; const n = U8(d); put(n, AT.now, x[0]); return n; }
  if (m.cmd === CMD.head && x.length >= 4) { coming = { id: from2(x, 0), at: 0, size: from2(x, 2) }; return null; }
  if (m.cmd === CMD.tail) { coming = null; return null; }
  if (m.cmd !== CMD.words || !coming) return null;
  const p = F.find(d, coming.id), n = U8(d); if (!p) return null; let hit = false;
  for (let i = 2; i + 2 < x.length; i += 3, coming.at++) { const at = p.at + 2 + coming.at, v = from3(x, i); if (coming.at < p.n && word(n, at) !== v) { put(n, at, v); hit = true; } }
  return hit ? n : null;
}

// ------------------------------------------------------------------ the preset
const T = ax8Translator(), BANK_LIST = range(BANKS).map((b) => [b, `Bank ${b + 1}: ${presetLabel(8 * b)} to ${presetLabel(8 * b + 7)}`]);
const sayName = (d) => msg(CMD.name, ...Array.from(F.getName(d).padEnd(32), (c) => c.charCodeAt(0)));
const nameText = (x) => { const t = x.slice(0, 32).map((c) => (c > 31 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd(); return t === '<EMPTY>' ? '' : t; };
const same = (a, b) => { const x = F.tidyEnd(U8(a)), y = F.tidyEnd(U8(b)); return range(AT.now).every((i) => word(x, i) === word(y, i)); };
const fromMessages = (list) => { const l = list.map(read).filter(Boolean); return l.some((m) => m.cmd === CMD.part) ? imageOf(l) : null; };
const SECTIONS = [['main', 'Preset'], ['grid', 'Grid'], ['scenes', 'Scenes'], ['pedals', 'Footswitches and MIDI'], ['mods', 'Modifiers'], ...[...F.FIXED.map((id) => byId.get(id)), ...F.PLACEABLE].map((b) => [sectionOf(b), b.name])].map(([key, label]) => ({ key, label }));
const sceneRows = (prefix, list) => list.map((b) => ({ label: b.name, keys: range(SCENES).map((s) => `${prefix}${b.id}.${s}`) }));
const columnRows = (prefix) => range(F.COLUMNS).slice(1).map((c) => ({ label: `Column ${c + 1}`, keys: range(F.ROWS).map((k) => `${prefix}${F.ROWS * c + k}`) }));
const ROWS = { Cables: columnRows('w'), 'On in each scene': sceneRows('on', withScenes), 'X or Y in each scene': sceneRows('xy', withScenes.filter((b) => b.xy)) };
const preset = {
  key: 'preset', page: 'Preset', navGroup: 'sounds', icon: '◆', label: 'Preset', size: F.SIZE, autoLoad: true, cols: 3, patchKinds: ['effect'], namesFrom: ['preset'], params, sections: SECTIONS,
  layout: [...new Set(params.map((p) => p.group))].map((group) => ({ group, ...(ROWS[group] ? { rows: ROWS[group], wide: true } : {}), ...(group === 'Preset' ? { wide: true } : {}) })),
  init: F.blank, name: F.getName, setName: F.setName, category: () => 'none', toCommon: T.toCommon, fromCommon: T.fromCommon, fetch: fetchHere, receive,
  nameField: { length: F.NAME, get: F.getName, set: F.setName, help: `${F.NAME} letters, digits and signs`, send: sayName },
  groupInfo: {
    Preset: { draw: drawGrid, wide: true, note: 'The signal goes from left to right. Dashed: bypassed. Blocks and cables are on the Grid page.' },
    'Column 1': { note: 'A block has one place: chosen again, it moves. A block that leaves the grid loses its settings. Shunt: lets the signal through.' }, Cables: { draw: drawGrid, wide: true, note: 'The rows of the column before that go into this one.' },
    'On in each scene': { wide: true, note: 'The scene being played changes at once. The others go out with Send.' }, 'X or Y in each scene': { wide: true, note: 'The set of settings that each scene plays. The others than the scene being played go out with Send.' },
    Sequencer: { note: 'STAGE: the level of the modifier source SEQUENCER at that step, in percent.', steps: { lanes: { '': 'Level' } } }, Arpeggiator: { note: 'STAGE: the shift of that step, in steps of the scale.' }, 'Ten taps': { note: 'Time and level of each tap.' },
    Bands: { note: 'TYPE sets how many bands there are and where they lie.' },
  },
  note: 'Edits the preset being played. Store keeps it in a place of the unit.',
  sendAll: { label: `Send to ${N}`, title: 'Replaces the preset being played, not a stored one', memory: false, build: (d) => [...dumpOf(d), msg(CMD.scene, F.sceneNow(d))] },
  toSyx: (d) => dumpOf(d).flatMap((b) => Array.from(b)), fromSyx: (list) => fromMessages(list),
  slots: {
    label: 'Presets', banks: BANK_LIST, count: () => 8, slotLabel: (b, i) => presetLabel(presetNo(b, i)), name: F.getName, writable: () => true, namesOnOpen: true,
    fetch: (api, b, i) => readPreset(api, presetNo(b, i)), fetchName: async (api, b, i) => nameText(await question(api, msg(CMD.presetName, ...highLow(presetNo(b, i))), CMD.presetName)),
    recall: (b, i) => [msg(CMD.select, ...highLow(presetNo(b, i)))], play: async (api, b, i) => { await api.g.client.send(msg(CMD.select, ...highLow(presetNo(b, i)))); const d = await fetchHere(api); api.g.setObjectData('preset', d, { fromDevice: true }); },
    store: (b, i, _ctx, d) => dumpOf(d, [b, i]), stored: async (api, b, i, d) => { const ok = same(await readPreset(api, presetNo(b, i)), d); if (!ok) api.toast?.(`Not stored: the ${N} did not confirm it`, 'warn', 8000); return ok; },
    note: () => 'Store writes the editor\'s preset into that place.',
  },
};

// ------------------------------------------------------------------ settings of the unit that it takes over MIDI
const EQS = [['Output 1', 15], ['Output 2', 26]], KEYS = ['F1 TAP', 'F1 HOLD', 'F2 TAP', 'F2 HOLD', 'F3 TAP', 'F3 HOLD'], KEY_AT = 46;
export const KEY_TEXTS = ['NONE', 'SINGLE PRST/BANK', 'STICKY PRST/BANK', 'STICKY PRST +/-', 'SINGLE SCENE', 'STICKY SCENE', 'PRESET UP', 'PRESET DN', 'TEMPO TAP', 'TUNER', 'SINGLE X/Y', 'STICKY X/Y', 'LOOPER CONTROL', 'BANK UP', 'BANK DOWN', 'SCENE 1/2 TOGGLE', 'EXIT'];
/** The unit changes the other numbers into NONE or EXIT. */
export const keyTakes = (i, v) => !(i % 2 && v === 8) && !(i > 1 && v >= 1 && v <= 3);
const GLOBALS = [...EQS.flatMap(([, at]) => range(11).map((i) => at + i)), ...KEYS.map((_k, i) => KEY_AT + i)], MID = TOP / 2, dbText = (v) => { const n = (24 * v) / TOP - 12; return (Math.abs(n) < 0.005 ? 0 : n).toFixed(2).slice(0, n < 0 ? 6 : 5); };
const gPut = (d, p, v) => { const i = GLOBALS.indexOf(p); if (i >= 0) { d[2 * i] = v >> 8; d[2 * i + 1] = v & 255; } }, gGet = (d, p) => { const i = GLOBALS.indexOf(p); return (d[2 * i] << 8) | d[2 * i + 1]; };
const initGlobals = () => { const d = new Uint8Array(2 * GLOBALS.length); for (const [, at] of EQS) range(11).forEach((i) => gPut(d, at + i, MID)); return d; };
const gParam = (p, more) => ({ key: `g${p}`, size: 2, get: (d) => gGet(d, p), set: (d, v) => gPut(d, p, v), send: (v) => setValue(GLOBAL, p, v), ...more });
const globalParams = [
  ...EQS.flatMap(([name, at]) => range(11).map((i) => gParam(at + i, { label: i < 10 ? `Band ${i + 1}` : 'Gain', group: `${name} EQ (dB)`, min: 0, max: TOP, control: 'fader', format: dbText, parse: (t) => { const n = Number.parseFloat(t); return Number.isNaN(n) ? NaN : Math.max(0, Math.min(TOP, Math.round(((n + 12) / 24) * TOP))); } }))),
  ...KEYS.map((label, i) => gParam(KEY_AT + i, { label, group: 'Function keys', min: 0, max: 16, control: 'list', options: KEY_TEXTS.map((t, v) => [v, t]).filter(([v]) => keyTakes(i, v)) })),
];
const globalAnswer = (x) => (x.length >= 7 && from2(x, 0) === GLOBAL ? { p: from2(x, 2), v: from3(x, 4) } : null);
const allGlobals = (d) => GLOBALS.map((p) => setValue(GLOBAL, p, gGet(d, p)));
const globalsFrom = (list) => { const d = initGlobals(); let hit = false; for (const m of list.map(read)) { const a = m?.cmd === CMD.value && globalAnswer(m.data); if (a && GLOBALS.includes(a.p)) { gPut(d, a.p, a.v); hit = true; } } return hit ? d : null; };
const globals = {
  key: 'globals', page: 'Global', icon: '⚙', label: 'Global', size: 2 * GLOBALS.length, autoLoad: true, cols: 3, mainlib: false, init: initGlobals, params: globalParams, receive: () => null,
  async fetch(api) { const d = initGlobals(); for (const p of GLOBALS) { const x = await question(api, msg(CMD.value, ...two(GLOBAL), ...two(p), 0, 0, 0, 0), CMD.value, (r) => globalAnswer(r)?.p === p); gPut(d, p, globalAnswer(x).v); } return d; },
  note: `Changes go to the ${N} as you make them. Its other settings cannot be reached over MIDI.`,
  sendAll: { label: `Send to ${N}`, memory: true, question: () => `Replace both output EQs and the function keys of the ${N}?`, build: allGlobals }, toSyx: (d) => allGlobals(d).flatMap((b) => Array.from(b)), fromSyx: globalsFrom,
};

// ------------------------------------------------------------------ files and dumps
function libraryItems(msgs) {
  const out = []; let list = null;
  for (const raw of msgs) { const m = read(raw); if (m?.cmd === CMD.start) list = { to: m.data, l: [] }; else if (m?.cmd === CMD.part) list?.l.push(m); else if (m?.cmd === CMD.end && list) { const d = imageOf([...list.l, m]); if (d && word(d, AT.version)) out.push({ object: 'preset', name: F.getName(d), slot: list.to[0] === HERE[0] ? 'Preset being played' : presetLabel(8 * list.to[0] + list.to[1]), data: d }); list = null; } }
  return out;
}
const isDump = (raw) => [CMD.start, CMD.part, CMD.end].includes(read(raw)?.cmd), whole = (got) => got.some((m) => read(m.raw ?? m)?.cmd === CMD.end);
const step = (label, entry, asks) => ({ label, entry, bytes: () => asks, accept: isDump, expect: whole, timeout: 4000, quiet: 2000, seconds: 4.3 });
const fullDump = [step('Preset being played', 'Preset being played', msg(CMD.dump, 0x7f, 0x7f)), { label: 'Global', entry: 'Global', bytes: () => GLOBALS.map((p) => msg(CMD.value, ...two(GLOBAL), ...two(p), 0, 0, 0, 0)), accept: (raw) => { const m = read(raw); return m?.cmd === CMD.value && !!globalAnswer(m.data); }, expect: GLOBALS.length, seconds: 1 }, ...range(PRESETS).map((n) => step(`Preset ${presetLabel(n)}`, 'Presets', msg(CMD.dump, ...highLow(n))))];
/** Messages that this editor makes; everything else of a file stays here (docs/devices/fractal-ax8.md, "Never sent"). */
const OWN = new Set([CMD.value, CMD.place, CMD.cable, CMD.modifier, CMD.name, CMD.bypass, CMD.scene, CMD.midi, CMD.select, CMD.start, CMD.part, CMD.end]), ASKS = new Set([CMD.globals, CMD.dump, CMD.version, CMD.used, CMD.nameIs, CMD.number, CMD.presetName, CMD.block]);
function skipOnSend(bytes) {
  if (!isUnit(bytes)) return null; const m = read(bytes), c = bytes[5];
  if (c >= 0x7a && c <= 0x7f) return 'firmware: use Fractal-Bot'; if (!m) return 'a damaged message (checksum)';
  if (c === CMD.start && !(m.data[0] === HERE[0] && !m.data[1]) && !(m.data[0] < BANKS && m.data[1] < 8)) return 'system data or cabinets: use Fractal-Bot';
  if ([CMD.answer, CMD.head, CMD.words, CMD.tail].includes(c)) return 'an answer of the unit'; return OWN.has(c) || ASKS.has(c) ? null : `a message that this editor does not use (${c.toString(16)})`;
}

// ------------------------------------------------------------------ demo unit
function simulate() {
  const demo = (n) => { const d = F.setName(F.blank(), `DEMO ${n + 1}`), chain = [[100, 133, 106, 108, 112, 110], [131, 134, 106, 108, 116, 112, 110], [102, 106, 108, 118, 114, 110], [124, 133, 106, 108, 122, 110]][n % 4]; chain.forEach((id, i) => { F.setCell(d, F.inRow(i + 1), id); }); F.setRaw(d, 106, 0, (7 * n + 6) % 263); F.setRaw(d, 110, 0, (3 * n) % 43); F.setFlag(d, 110, 8 + 1, 1); return d; };
  const stored = new Map(), at = (n) => { if (!stored.has(n)) stored.set(n, n < 32 ? demo(n) : F.blank()); return stored.get(n); }, state = { now: U8(demo(0)), number: 0, globals: initGlobals(), stored }; let taking = null;
  const ok = (c, code = 0) => msg(CMD.answer, c, code), chars = (t) => [...Array.from(t.padEnd(32), (c) => c.charCodeAt(0)), 0], blockMsgs = (id) => { const p = F.find(state.now, id); if (!p) return [ok(CMD.block, 6)]; const w = range(p.n).map((i) => word(state.now, p.at + 2 + i)), out = [msg(CMD.head, ...two(id), ...two(p.n), +byId.get(id).xy)]; for (let i = 0; i < w.length; i += PART) { const l = w.slice(i, i + PART); out.push(msg(CMD.words, ...two(l.length), ...l.flatMap(three))); } return [...out, msg(CMD.tail)]; };
  return { state, handle(b) {
    const m = read(b); if (!m) return []; const x = m.data, d = state.now;
    switch (m.cmd) {
      case CMD.dump: { const n = x[0] === 0x7f ? null : 128 * x[0] + x[1]; return n === null ? dumpOf(d) : n < PRESETS ? dumpOf(at(n)) : [ok(m.cmd, 1)]; }
      case CMD.start: taking = { to: x, l: [] }; return [ok(m.cmd)]; case CMD.part: taking?.l.push(m); return [ok(m.cmd)];
      case CMD.end: { const n = taking && imageOf([...taking.l, m], F.sceneNow(d)); if (!n) return [ok(m.cmd, 19)]; if (taking.to[0] === HERE[0]) state.now = n; else stored.set(8 * taking.to[0] + taking.to[1], n); taking = null; return [ok(m.cmd)]; }
      case CMD.scene: if (x[0] === 0x7f) return [msg(m.cmd, F.sceneNow(d))]; if (x[0] < SCENES) put(d, AT.now, x[0]); return [];
      case CMD.name: F.setName(d, String.fromCharCode(...x.slice(0, F.NAME))); return [ok(m.cmd)];
      case CMD.presetName: { const n = 128 * x[0] + x[1]; return n < PRESETS ? [msg(m.cmd, ...chars(n < 32 || stored.has(n) ? F.getName(at(n)) : '<EMPTY>'))] : [ok(m.cmd, 1)]; }
      case CMD.select: state.number = 128 * x[0] + x[1]; if (state.number < PRESETS) state.now = U8(at(state.number)); return [ok(m.cmd)];
      case CMD.number: return [msg(m.cmd, ...highLow(state.number))]; case CMD.version: return [msg(m.cmd, 10, 1, 0, 0, 0, 0)];
      case CMD.place: { const id = from2(x, 0); F.setCell(d, x[2], id >= F.SHUNT ? F.SHUNT_CHOICE : id); return [ok(m.cmd)]; }
      case CMD.cable: F.setCable(d, x[0], x[1], x[2]); return [ok(m.cmd)]; case CMD.block: return blockMsgs(from2(x, 0));
      case CMD.bypass: if (x[3]) F.setFlag(d, from2(x, 0), 8 + F.sceneNow(d), x[2]); return [msg(m.cmd, ...two(from2(x, 0)), F.bypassed(d, from2(x, 0)))];
      case CMD.midi: { const v = from2(x, 4); put(d, x[2] === 0 ? AT.pc + x[1] : x[2] === 1 ? AT.channel + x[1] : AT.mode + x[2] - 2, v === 0x3fff ? F.NO_PROGRAM : v); return [msg(m.cmd, ...x.slice(1))]; }
      case CMD.value: { const id = from2(x, 0), k = from2(x, 2), v = from3(x, 4); if (id === GLOBAL) { if (x[7]) gPut(state.globals, k, v); return [msg(m.cmd, ...two(id), ...two(k), ...three(gGet(state.globals, k)), 0, 0, 0, 0, 0)]; } if (!F.find(d, id)) return [ok(m.cmd, 6)]; if (x[7]) { if (k === HALF) F.setFlag(d, id, F.sceneNow(d), v & 1); else F.setRaw(d, id, k, v); } return [msg(m.cmd, ...two(id), ...two(k), ...three(k === HALF ? F.isY(d, id) : F.raw(d, id, k)), 0, 0, 0, 0, 0)]; }
      case CMD.modifier: { const id = from2(x, 0), k = from2(x, 2), f = from2(x, 4), v = from3(x, 6); let n = F.modNumbers.find((i) => targetOf(d, i) === targetNo(id, k)); if (x[9]) { if (!n && f === MOD.source && v) { n = F.modNumbers.find((i) => !F.modOf(d, i)); if (n) F.addMod(d, n, id, k, v); } else if (n && f === MOD.source && !v) F.dropMod(d, n); else if (n) F.setMod(d, n, f, v); } return [n ? msg(m.cmd, ...two(id), ...two(k), ...two(f), ...three(v), 0) : ok(m.cmd, 8)]; }
      default: return [ok(m.cmd, 5)];
    }
  } };
}

const NAMES = { [CMD.globals]: 'global settings', [CMD.value]: 'setting', [CMD.dump]: 'request for a preset', [CMD.place]: 'block on the grid', [CMD.cable]: 'cable', [CMD.modifier]: 'modifier', [CMD.version]: 'program version', [CMD.name]: 'name', [CMD.bypass]: 'bypass', [CMD.presetName]: 'name of a stored preset', [CMD.select]: 'choose a preset', [CMD.scene]: 'scene', [CMD.midi]: 'scene MIDI or footswitch', [CMD.block]: 'request for a block', [CMD.head]: 'settings of a block, start', [CMD.words]: 'settings of a block', [CMD.tail]: 'settings of a block, end', [CMD.start]: 'preset, start', [CMD.part]: 'preset, part', [CMD.end]: 'preset, end' };
const isRequest = (b) => { const m = read(b); return !!m && (ASKS.has(m.cmd) && m.data.length < 8 || (m.cmd === CMD.scene && m.data[0] === 0x7f) || (m.cmd === CMD.value && m.data.length === 8 && !m.data[7])); };
const def = {
  keyboard: false, identity: false, deviceId: false, sysex: { manufacturer: [0x00, 0x01, 0x74], model: [0x08] }, minGap: 5,
  coverage: 'Edits presets with the grid, all blocks, X and Y, scenes, modifiers and footswitches, the 512 stored presets and the two output EQs. Checked against the AX8\'s own program 10.01 in an emulator, not on hardware.',
  /** The unit writes its flash memory after the first and the last message of a stored preset; a choice of type loads settings. */
  gapAfter: (b) => { const m = read(b); return !m ? 0 : m.cmd === CMD.start ? (m.data[0] === HERE[0] ? 50 : 500) : m.cmd === CMD.part ? 10 : m.cmd === CMD.end ? 500 : m.cmd === CMD.select ? 300 : m.cmd === CMD.place ? 50 : m.cmd === CMD.scene && m.data[0] !== 0x7f ? 80 : m.cmd === CMD.value && m.data[7] && from2(m.data, 2) === 0 && from2(m.data, 0) !== GLOBAL ? 60 : 0; },
  isOwn: isUnit, isRequest, recognise: (b) => { const m = read(b); return !!m && m.cmd in NAMES; }, libraryItems, skipOnSend, simulate, fullDump,
  refusal: (b) => { const m = read(b); return m?.cmd === CMD.answer && m.data[1] ? CODES[m.data[1]] ?? `code ${m.data[1]}` : null; },
  describe: (b) => { const m = read(b); if (!m) return isUnit(b) ? `${N}: damaged message` : null; return m.cmd === CMD.answer ? `${N}: ${m.data[1] ? `refused ${NAMES[m.data[0]] ?? m.data[0].toString(16)} (${CODES[m.data[1]] ?? m.data[1]})` : `took ${NAMES[m.data[0]] ?? m.data[0].toString(16)}`}` : m.cmd === CMD.start ? `${N}: ${placeName(m.data)}, start` : `${N}: ${NAMES[m.cmd] ?? `message ${m.cmd.toString(16)}`}${m.cmd === CMD.value && byId.has(from2(m.data, 0)) ? ` ${byId.get(from2(m.data, 0)).name}` : ''}`; },
  speedTest: { target: { object: 'preset', label: 'Preset being played' } }, objects: [preset, globals],
  requests: [{ label: 'Preset being played', bytes: () => msg(CMD.dump, 0x7f, 0x7f) }, { label: 'Program version', bytes: () => msg(CMD.version) }],
  midiNotes: ['USB and the MIDI sockets take the same messages; a preset needs about 4 seconds over the sockets.', 'After a change on the unit itself press Get from device.', 'For firmware, cabinets and a backup of the system use Fractal-Bot.'],
};
export default def;
export const _test = { F, params, GLOBALS, preset, globals, targetNo, targetOf, rereads, initGlobals, same };
