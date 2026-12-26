// E-mu Emulator IV and its family, under EOS (E4, E4K, E64, E6400, E4X, E4XT, E5000 and the Ultras): one OS, one remote protocol.
// Read from EOS 4.70 (4.62, 4.10 and 2.80 compared), checked by running 4.70 in an emulator (tools/emu/e4). docs/devices/emu-e4.md.
//
// F0 18 21 <device ID, 7F: all> 55 <command> ... F7; numbers and values are 14 bits, low seven bits first, signed:
//   01 n (id value)... sum    sets parameters, n: pairs of bytes (42 parameters at most); 02 n id... sum asks: one 01 for each
//   223 / 224 / 225 / 226     choose the preset, link, voice and zone that the numbers after them mean (223 forgets the others)
//   05, 06 p / 09, 0A s       name of a preset / a sample, and its request; "Empty Preset", "Empty Sample" where there is none
//   0D 05 p                   asks for a preset: 0D 03 header, 0D 04 k packets of 244 bytes, 7B at the end; 7D: there is none
//   7A k / 79 k               "taken" / "again" for each part: the unit sends the next one only then (def.answer)
//   0E p, 0D 01, 0D 02 k, 7F k, 7E k   the same before EOS 4: packets of 256 bytes, links without their filters
//   70 p q                    copies preset p to place q, whatever is there (7D: there is no p)
//   72 / 73                   the multimode map: preset, volume, pan and submix of 16 channels (32 with the MIDI expansion)
// A preset that is sent takes its place in memory at once. There is no edit buffer: every edit changes the preset itself.
import { h, clear, toast } from '../../core/ui/dom.js';
import { charRange, nameInput } from '../generic/namefield.js';
import * as P from './emu-e4-params.js';
import { presetToCommon, presetFromCommon, multiToCommon, multiFromCommon } from './emu-e4-translate.js';

const ALL = 0x7f, PACKET = 244, OLD_PACKET = 256, BANK = 100, EMPTY = /^Empty (Preset|Sample)$/, w = P.lo7;
export const CMD = { set: 1, ask: 2, name: 5, askName: 6, sample: 9, askSample: 0x0a, dump: 0x0d, askOld: 0x0e, copy: 0x70, map: 0x72, askMap: 0x73, again: 0x79, taken: 0x7a, end: 0x7b, wait: 0x7c, cancel: 0x7d, againOld: 0x7e, takenOld: 0x7f };
export const DUMP = { oldHead: 1, oldData: 2, head: 3, data: 4, ask: 5 };
const sum = (d) => ~d.reduce((a, b) => a + b, 0) & 127, u8 = (x) => Uint8Array.from(x), num3 = (n) => String(n).padStart(3, '0'), text = (b) => String.fromCharCode(...b);
const dev = (ctx) => (ctx?.deviceId ?? ALL) & 127;

// ------------------------------------------------------------------ messages
export const message = (id, cmd, ...data) => u8([0xf0, 0x18, 0x21, id & 127, 0x55, cmd, ...data, 0xf7]);
export const isE4 = (m, cmd) => m?.length > 6 && m[0] === 0xf0 && m[1] === 0x18 && m[2] === 0x21 && m[4] === 0x55 && (cmd === undefined || m[5] === cmd);
const n14 = (m, i) => m[i] | (m[i + 1] << 7);
export const setMessage = (id, pairs) => { const d = pairs.flatMap(([n, v]) => [...w(n), ...w(v)]); return message(id, CMD.set, 2 * pairs.length, ...d, sum(d)); };
export const askMessage = (id, ids) => { const d = ids.flatMap(w); return message(id, CMD.ask, ids.length, ...d, sum(d)); };
/** The parameters a message 01 sets: [[number, value]]. */
export const pairsOf = (m) => { const out = []; for (let i = 7; i + 3 < m.length - 1; i += 4) out.push([n14(m, i), P.s14(m[i + 2], m[i + 3])]); return out; };
const chunks = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, (i + 1) * n));
const size4 = (n) => [0, 7, 14, 21].map((s) => (n >> s) & 127), COUNTS = [P.GLOBALS, P.LINK, P.VOICE, P.ZONE];
/** The preset without the link words EOS 2 and 3 do not know (251-266), and with them again (all off). */
export function toOld(d) { const l = P.linksOf(d), at = (i) => P.NAME + 2 * i, out = [...d.subarray(0, at(P.GLOBALS + 1))]; for (let k = 0; k < l; k++) out.push(...d.subarray(at(P.linkAt(d, k)), at(P.linkAt(d, k) + 13))); out.push(...d.subarray(at(P.linkAt(d, l)))); return u8(out); }
export function fromOld(b) { const l = P.linksOf(b), at = P.NAME + 2 * (P.GLOBALS + 1), out = [...b.subarray(0, at)]; for (let k = 0; k < l; k++) out.push(...b.subarray(at + 26 * k, at + 26 * (k + 1)), ...Array(32).fill(0)); out.push(...b.subarray(at + 26 * l)); return u8(out); }
/** A whole preset for place n. */
export function presetMessages(id, n, d, old = false) {
  if (old) { const b = u8([...w(n), ...toOld(d)]); return [message(id, CMD.dump, DUMP.oldHead, 0, ...size4(b.length)), ...chunks([...b], OLD_PACKET).map((x, i) => message(id, CMD.dump, DUMP.oldData, (i + 1) & 127, ...x, sum(x))), message(id, CMD.end)]; }
  return [message(id, CMD.dump, DUMP.head, ...w(n), ...size4(d.length + 2), ...COUNTS.flatMap(w)), ...chunks([...d], PACKET).map((x, i) => message(id, CMD.dump, DUMP.data, ...w(i + 1), ...x, sum(x))), message(id, CMD.end)];
}
/** What a dump cannot bring: the unit takes a voice's delay above 8191 ms in one as 0, so it is set once more by its number. */
const longDelays = (id, n, d) => P.voices(d).map((_, v) => [v, P.read(d, 'v', 61, v)]).filter(([, ms]) => ms > 8191).map(([v, ms]) => setMessage(id, [[223, n], [225, v], [61, ms]]));
/** All messages that put a preset into place n. */
export const storeMessages = (id, n, d, old = false) => [...presetMessages(id, n, d, old), ...longDelays(id, n, d)];
const isHead = (m) => isE4(m, CMD.dump) && ((m[6] === DUMP.head && m.length === 22) || (m[6] === DUMP.oldHead && m.length === 13));
const isData = (m) => isE4(m, CMD.dump) && (m[6] === DUMP.data || m[6] === DUMP.oldData) && m.length > 11;
const sound = (m) => sum(m.subarray(m[6] === DUMP.data ? 9 : 8, m.length - 2)) === m[m.length - 2] || m[m.length - 2] === 127;
const isEnd = (m) => isE4(m) && m[5] === CMD.end, isEndOrNo = (m) => m?.length >= 7 && m[1] === 0x18 && m[2] === 0x21 && m[4] === 0x55 && (m[5] === CMD.end || m[5] === CMD.cancel);
const isPart = (m) => isHead(m) || (isData(m) && sound(m)) || isEndOrNo(m);
/** The word each part from the unit waits for. */
export function answer(m) {
  if (!isE4(m, CMD.dump)) return null;
  const id = m[3];
  if (m[6] === DUMP.head) return message(id, CMD.taken, 0, 0);
  if (m[6] === DUMP.oldHead) return message(id, CMD.takenOld, 0);
  if (!isData(m)) return null;
  return m[6] === DUMP.data ? message(id, sound(m) ? CMD.taken : CMD.again, m[7], m[8]) : message(id, sound(m) ? CMD.takenOld : CMD.againOld, m[7]);
}
/** The presets in a list of messages: [{ n, data, msgs }]; one with a part missing, damaged or of an unknown layout is left out. */
export function presetsOf(msgs) {
  const out = []; let cur = null;
  const done = () => {
    const x = cur; cur = null; if (!x || x.bytes.length < x.size - 2) return; // (the unit announces two bytes more than it sends)
    let d = u8(x.bytes), { n } = x; if (x.old) { n = n14(d, 0); try { d = fromOld(d.subarray(2)); } catch { return; } }
    if (P.isPreset(d)) out.push({ n, data: d, msgs: x.msgs });
  };
  for (const m of msgs) {
    if (isHead(m)) {
      done(); const old = m[6] === DUMP.oldHead, at = old ? 8 : 9, size = m[at] | (m[at + 1] << 7) | (m[at + 2] << 14) | (m[at + 3] << 21);
      cur = !old && COUNTS.some((x, i) => n14(m, 13 + 2 * i) !== x) ? null : { old, n: old ? 0 : n14(m, 7), size, bytes: [], next: 1, msgs: [m] };
    } else if (cur && isData(m) && (m[6] === DUMP.oldData) === cur.old) {
      const k = cur.old ? m[7] : n14(m, 7);
      if (!sound(m) || k === ((cur.next - 1) & (cur.old ? 127 : 16383))) continue; // a damaged part, or one that came twice
      if (k !== (cur.next & (cur.old ? 127 : 16383))) { cur = null; continue; }
      cur.bytes.push(...m.subarray(cur.old ? 8 : 9, m.length - 2)); cur.next++; cur.msgs.push(m);
    } else if (cur && isEnd(m)) { cur.msgs.push(m); done(); }
  }
  done();
  return out;
}
const isMap = (m) => isE4(m, CMD.map) && (m.length === 135 || m.length === 263), mapOf = (m) => m.slice(6, m.length - 1);
const isName = (m, cmd, n) => isE4(m, cmd) && m.length === 25 && (n === undefined || n14(m, 6) === n), nameIn = (m) => text(m.subarray(8, m.length - 1)).trimEnd();
export const nameMessage = (id, cmd, n, name) => message(id, cmd, ...w(n), ...[...String(name).padEnd(16).slice(0, 16)].map((c) => c.charCodeAt(0) & 127));
const MASTER = new Set(P.MASTER_IDS), isMaster = (m) => isE4(m, CMD.set) && pairsOf(m).length > 0 && pairsOf(m).every(([id]) => MASTER.has(id));
/** The master settings in a list of messages (null: none); a number the unit does not have is marked so. */
export function masterOf(msgs) {
  const l = msgs.filter(isMaster).flatMap(pairsOf); if (!l.length) return null;
  const d = new Uint8Array(2 * P.MASTER_IDS.length), have = new Map(l); for (const id of P.MASTER_IDS) P.masterSet(d, id, have.get(id) ?? P.NONE);
  return d;
}
export const masterMessages = (id, d) => chunks(P.MASTER_IDS.map((n) => [n, P.masterGet(d, n)]).filter(([, v]) => v !== P.NONE), 42).map((x) => setMessage(id, x));
const recall = (n, ctx) => { const c = (ctx?.channel ?? 0) & 15; return [[0xb0 | c, 0, 0], [0xb0 | c, 32, n >> 7], [0xc0 | c, n & 127]]; };

// ------------------------------------------------------------------ reading
const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
/** The preset of the unit's memory the page holds: { n, d }; old: this unit speaks the protocol of EOS 2 and 3. */
const live = { n: null, d: null }, unit = { old: false, undo: null }; // undo: { n, d } what the last copy replaced
const isLive = (d) => live.n !== null && same(live.d, d);
const setLive = (n, d) => { live.n = n; live.d = Uint8Array.from(d); };
const ask = async (g, bytes, match, timeout = 2500) => { const r = await g.client.request(bytes, { match: (_m, raw) => match(raw), timeout }); return Uint8Array.from(r.raw ?? r); };
const rawsOf = (r) => r.messages.map((m) => Uint8Array.from(m.raw ?? m));
const place = (n) => `P${num3(n)}`;
export async function readPreset(g, n) {
  const id = dev(g.ctx), get = async (old, timeout) => rawsOf(await g.client.request(old ? message(id, CMD.askOld, ...w(n)) : message(id, CMD.dump, DUMP.ask, ...w(n)), { collect: (_m, raw) => isPart(raw), complete: (l) => isEndOrNo(l.at(-1).raw ?? l.at(-1)), timeout }));
  let l = null;
  if (!unit.old) for (let t = 0; t < 2 && !l; t++) { try { l = await get(false, 2000); } catch (e) { if (e?.cancelled) throw e; } }
  if (!l) { l = await get(true, 2500); unit.old = true; }
  if (l.some((m) => m[5] === CMD.cancel)) throw new Error(`There is no preset ${place(n)} in memory.`);
  const x = presetsOf(l)[0];
  if (!x) throw new Error('The preset came incomplete. Try again.');
  return x.data;
}
/** The preset at place n, or null when there is none. */
const presetAt = (g, n) => readPreset(g, n).catch((e) => { if (/^There is no preset/.test(e.message)) return null; throw e; });
/** What the unit now has at place n: into the lists, and into the page when it shows that place. */
function nowAt(api, n, d) {
  const [b, i] = slotOf(n); api.g.setSlotName('preset', b, i, P.nameOf(d));
  if (live.n === n) { P.view.voice = P.view.link = P.view.zone = 0; setLive(n, d); api.g.setObjectData('preset', d); api.g.emit?.('badge', 'preset'); }
}
/** Sends the messages of preset d for place n and reads it back. */
async function putBack(api, n, d) {
  for (const m of storeMessages(dev(api.ctx), n, d, unit.old)) await api.g.client.send(m);
  if (!same(await presetAt(api.g, n), d)) return false;
  nowAt(api, n, d); return true;
}
async function copyPreset(api) {
  const label = (n) => { const [b, i] = slotOf(n), x = api.g.slotNames?.preset?.get(`${b}:${i}`); return `${place(n)}${x ? ` ${x}` : ''}`; };
  const list = () => Array.from({ length: P.PRESETS }, (_, n) => ({ value: String(n), label: label(n) })), from0 = live.n ?? 0;
  const r = await api.form('Copy preset', [{ key: 'from', label: 'Preset', type: 'select', value: String(from0), options: list() }, { key: 'to', label: 'To', type: 'select', value: String(Math.min(P.PRESETS - 1, from0 + 1)), options: list() }], 'Copy', 'The unit copies it in its memory. Save the bank on the unit to keep it.');
  if (!r) return;
  const from = Number(r.from), to = Number(r.to), g = api.g;
  if (from === to) { api.toast('Choose two different places.', 'warn'); return; }
  const d = await presetAt(g, from);
  if (!d) { api.toast(`There is no preset ${place(from)} in memory.`, 'warn'); return; }
  const was = await presetAt(g, to); // kept here until the next copy
  if (was && !await api.confirm(`Replace ${place(to)}?`, `"${P.nameOf(was)}" is replaced by "${P.nameOf(d)}". "Put back" brings it back until the next copy or until you leave the page.`, 'Replace')) return;
  await g.client.send(message(dev(api.ctx), CMD.copy, ...w(from), ...w(to)));
  if (same(await presetAt(g, to), d)) { unit.undo = was ? { n: to, d: was } : null; nowAt(api, to, d); g.emit?.('badge', 'preset'); api.toast(`${place(from)} copied to ${place(to)}`, 'good', 2500); return; }
  const back = was ? await putBack(api, to, was) : true;
  api.toast(back ? 'The copy failed; nothing changed.' : `The copy failed. Read ${place(to)} again.`, 'bad');
}
const slotOf = (n) => [Math.floor(n / BANK), n % BANK];
const readName = async (g, n) => nameIn(await ask(g, message(dev(g.ctx), CMD.askName, ...w(n)), (m) => isName(m, CMD.name, n)));
const readSampleName = async (g, n) => nameIn(await ask(g, message(dev(g.ctx), CMD.askSample, ...w(n)), (m) => isName(m, CMD.sample, n)));
const samplesIn = (d) => [...new Set(P.voices(d).flatMap((x, v) => (x.zones > 1 ? Array.from({ length: x.zones }, (_, z) => P.read(d, 'z', 38, v, z)) : [P.read(d, 'v', 38, v)])))].filter((n) => n >= 0 && n < P.SAMPLES);
/** Reads the names of the samples and links a preset uses, where they are not known yet; quietly, after it is shown. */
async function readNamesFor(g, d) {
  const known = (key, k) => g.slotNames?.[key]?.has(k);
  try {
    for (const n of samplesIn(d)) if (!known('sample', `0:${n}`)) g.setSlotName('sample', 0, n, await readSampleName(g, n));
    for (let l = 0; l < P.linksOf(d); l++) { const n = P.read(d, 'l', 23, l), [b, i] = slotOf(n); if (n < P.PRESETS && !known('preset', `${b}:${i}`)) g.setSlotName('preset', b, i, await readName(g, n)); }
  } catch { /* the lists keep their numbers */ } finally { lastNames = g.slotNames?.sample ?? null; }
}
async function edit(g, n) {
  const d = await readPreset(g, n);
  P.view.voice = P.view.link = P.view.zone = 0; setLive(n, d); g.emit?.('badge', 'preset'); void readNamesFor(g, d);
  return d;
}

// ------------------------------------------------------------------ the preset page
function sendParam(p, v, d, ctx) {
  if (p.view || live.n === null) return [];
  const before = Uint8Array.from(live.d); p.set(before, v);
  if (!same(before, d)) return []; // another sound than the unit's
  live.d = before;
  const at = { p: [], l: [[224, P.shownLink(d)]], v: [[225, P.shownVoice(d)]], z: [[225, P.shownVoice(d)], [226, P.shownZone(d)]] }[p.kind];
  return [setMessage(dev(ctx), [[223, live.n], ...at, [p.id, v]])];
}
/** Changes the shown preset as a whole: here and, while it is the unit's, there. */
function apply(g, d) {
  const on = isLive(g.objectData.preset);
  g.setObjectData('preset', d);
  if (on) { setLive(live.n, d); g.emit?.('badge', 'preset'); storeMessages(dev(g.ctx), live.n, d, unit.old).forEach((m, i) => g.client.send(m, { group: 'preset:whole', first: i === 0 }).catch((e) => g.error(e, 'Send'))); }
}
const nameOfSample = (g, n) => { const x = g?.slotNames?.sample?.get(`0:${n}`); return n < 0 ? 'Multisample' : `S${num3(n)}${x ? ` ${x}` : ''}`; };
const span = (a, b, f = String) => `${f(a)} - ${f(b)}`;
/** A table with a row for each voice, zone or link; a click shows it, the buttons change the preset. */
function table(head, rows, shown, pick, buttons) {
  return h('div.col', rows.length ? h('div.table-wrap', { style: 'max-height:280px;overflow:auto' }, h('table.list', h('thead', h('tr', head.map((x) => h('th', x)))),
    h('tbody', rows.map((r, i) => h('tr', { style: `cursor:pointer${i === shown ? ';font-weight:600' : ''}`, 'aria-selected': i === shown ? 'true' : 'false', onclick: () => { if (i !== shown) pick(i); } }, r.map((c) => h('td', c))))))) : null,
  h('div.row', { style: 'flex-wrap:wrap;gap:6px;margin-bottom:10px' }, buttons.map(([label, title, run, off]) => h('button.btn.small', { title, disabled: !!off, onclick: run }, label))));
}
const full = (d) => { if (P.linksOf(d) + P.voicesOf(d) < P.MAX_PARTS) return false; toast('A preset holds 256 voices and links at most.', 'warn'); return true; };
const draws = {
  Voice: ({ data: d, set, g }) => {
    lastNames = g?.slotNames?.sample ?? lastNames;
    const v = P.shownVoice(d), one = (id, i) => P.read(d, 'v', id, i), go = (to, x) => { P.view.voice = to; P.view.zone = 0; apply(g, x); };
    return table(['Voice', 'Group', 'Sample', 'Keys', 'Velocity', 'Filter', 'Volume'], P.voices(d).map((x, i) => [String(i + 1), String(one(37, i)), x.zones > 1 ? `${x.zones} zones` : nameOfSample(g, one(38, i)), span(one(45, i), one(47, i), P.keyName), span(one(49, i), one(51, i)), P.FILTERS[one(82, i)]?.name ?? '', `${one(39, i)}dB`]), v, (i) => set('voice@voices', i), [
      ['New voice', 'A voice as the unit makes a new one', () => { if (!full(d)) go(P.voicesOf(d), P.addVoice(d)); }], ['Copy voice', 'A copy of the voice shown, at the end', () => { if (!full(d)) go(P.voicesOf(d), P.addVoice(d, P.voiceBytes(d, v))); }],
      ['Delete voice', 'Takes the voice shown out of the preset', () => go(Math.max(0, v - 1), P.deleteVoice(d, v)), P.voicesOf(d) < 2]]);
  },
  Zone: ({ data: d, set, g }) => {
    const v = P.shownVoice(d), n = P.voices(d)[v].zones, z = P.shownZone(d), one = (id, i) => P.read(d, 'z', id, v, i), go = (to, x) => { P.view.zone = to; apply(g, x); };
    return table(['Zone', 'Sample', 'Original key', 'Keys', 'Velocity', 'Volume'], n > 1 ? Array.from({ length: n }, (_, i) => [String(i + 1), nameOfSample(g, one(38, i)), P.keyName(one(44, i) & 127), span(one(45, i), one(47, i), P.keyName), span(one(49, i), one(51, i)), `${one(39, i)}dB`]) : [], z, (i) => set('zone@zones', i), [
      [n > 1 ? 'Add zone' : 'Make a multisample', n > 1 ? 'A copy of the zone shown, at the end' : 'Two zones, both with the voice\'s sample: more samples in one voice', () => { if (n < P.MAX_PARTS - 1) go(n > 1 ? n : 1, P.addZone(d, v, z)); }],
      ['Delete zone', n === 2 ? 'The other zone\'s sample becomes the voice\'s' : 'Takes the zone shown out of the voice', () => go(Math.max(0, z - 1), P.deleteZone(d, v, z)), n < 2]]);
  },
  Link: ({ data: d, set, g }) => {
    const n = P.linksOf(d), l = P.shownLink(d), one = (id, i) => P.read(d, 'l', id, i), go = (to, x) => { P.view.link = to; apply(g, x); }, name = (p) => { const [b, i] = slotOf(p), x = g?.slotNames?.preset?.get(`${b}:${i}`); return `${place(p)}${x ? ` ${x}` : ''}`; };
    return table(['Link', 'Preset', 'Keys', 'Velocity', 'Volume'], Array.from({ length: n }, (_, i) => [String(i + 1), name(one(23, i)), span(one(28, i), one(30, i), P.keyName), span(one(32, i), one(34, i)), `${one(24, i)}dB`]), l, (i) => set('link@links', i), [
      ['New link', 'Another preset that plays along', () => { if (!full(d)) go(n, P.addLink(d)); }], ['Copy link', 'A copy of the link shown, at the end', () => { if (!full(d)) go(n, P.addLink(d, P.linkBytes(d, l))); }, !n], ['Delete link', 'Takes the link shown out', () => go(Math.max(0, l - 1), P.deleteLink(d, l)), !n]]);
  },
};
const GROUPS = [...new Set(P.PRESET_PARAMS.map((p) => p.group))];
const LAYOUT = GROUPS.map((group) => (group === 'Cords' ? { group, wide: true, rows: Array.from({ length: 18 }, (_, n) => ({ label: `Cord ${n}`, keys: [`v${129 + 3 * n}`, `v${130 + 3 * n}`, `v${131 + 3 * n}`] })) } : { group, ...(['Voice', 'Zone', 'Link', 'Voice shown'].includes(group) ? { wide: true } : {}) }));
const names = async (api, bank, onName, stop) => { for (let i = 0; i < BANK && !stop?.(); i++) { const n = await readName(api.g, bank * BANK + i); onName(i, EMPTY.test(n) ? '(empty)' : n); } };
const CHARS = charRange(32, 126);
const preset = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', cols: 3, init: () => { P.view.voice = P.view.link = P.view.zone = 0; return P.initPreset(); }, params: P.PRESET_PARAMS, sections: P.PRESET_SECTIONS, layout: LAYOUT, namesFrom: ['sample', 'preset'],
  groupInfo: { ...Object.fromEntries(Object.entries(draws).map(([k, draw]) => [k, { draw }])), 'Amplifier envelope': { envelope: P.envelopeSpec(70) }, 'Filter envelope': { envelope: P.envelopeSpec(93, true) }, 'Auxiliary envelope': { envelope: P.envelopeSpec(117, true) }, 'LFO 1': { envelope: false }, 'LFO 2': { envelope: false } },
  name: P.nameOf, nameField: { length: P.NAME, chars: CHARS, help: 'Letters, digits and signs', get: P.nameOf, set: P.setName, send: (d, ctx) => { if (live.n === null) return null; const b = Uint8Array.from(live.d); b.set(d.subarray(0, P.NAME)); if (!same(b, d)) return null; live.d = b; return [nameMessage(dev(ctx), CMD.name, live.n, P.nameOf(d))]; } },
  match: (raw) => isHead(raw), decode: () => P.initPreset(), sendParam,
  badge: (g) => { const d = g.objectData?.preset; if (!d) return null; return isLive(d) ? { text: `Live: ${place(live.n)}`, kind: 'live', title: 'Changes go into this preset in the unit\'s memory as you make them' } : { text: 'Only here', kind: 'warn', title: 'Edit a preset, or store this one, to hear it' }; },
  warning: () => (live.n === null ? 'What is here is not in the unit yet: Edit one of its presets, or store this one, and changes are heard as you make them.' : null),
  toSyx: (d, ctx) => presetMessages(dev(ctx), isLive(d) ? live.n : 0, d), fromSyx: (msgs) => presetsOf(msgs)[0]?.data ?? null,
  slots: {
    label: 'Presets', banks: Array.from({ length: P.PRESETS / BANK }, (_, b) => [b, `${place(b * BANK)}-${num3(b * BANK + BANK - 1)}`]), count: BANK, slotLabel: (b, i) => place(b * BANK + i), name: P.nameOf, namesOnOpen: true,
    scanBank: names, fetch: (api, b, i) => edit(api.g, b * BANK + i), fetchName: async (api, b, i) => { const n = await readName(api.g, b * BANK + i); return EMPTY.test(n) ? '(empty)' : n; }, recall: (b, i, ctx) => recall(b * BANK + i, ctx),
    store: (b, i, ctx, d) => { const n = b * BANK + i; setLive(n, d); return storeMessages(dev(ctx), n, d, unit.old); },
    storeQuestion: (b, i, ctx) => { const n = b * BANK + i, x = ctx?.names?.preset?.get(`${b}:${i}`); return `Store as ${place(n)}? ${x === '(empty)' ? 'The place is free.' : `This replaces ${x ? `"${x}"` : 'what is there'}.`} From then on, changes here are changes there.`; },
    note: 'Play selects a preset on the MIDI channel. Edit reads it; there is no edit buffer, so changes go into it at once. Save the bank on the unit to keep them.',
  },
  actions: [
    { label: 'Init', title: 'A new preset with one voice, into the editor', run: async (api) => { P.view.voice = P.view.link = P.view.zone = 0; api.setData(P.initPreset()); } },
    { label: 'Read sample names', title: 'The names of all 1000 sample places, for the lists', run: (api) => readSamples(api.g) },
    { label: 'Copy preset', title: 'Copies a preset to another place in the unit\'s memory', needs: 'reply', run: copyPreset },
    { label: 'Put back', title: 'Undo the last copy: brings back the preset it replaced', needs: 'reply', available: () => !!unit.undo, run: async (api) => {
      const { n, d } = unit.undo; if (!await api.confirm(`Put back "${P.nameOf(d)}"?`, `It goes to ${place(n)} and replaces the copy.`, 'Put back')) return;
      if (await putBack(api, n, d)) { unit.undo = null; api.g.emit?.('badge', 'preset'); api.toast(`${place(n)} is back`, 'good', 2500); } else api.toast('It did not arrive whole. Try again.', 'bad');
    } },
  ],
  note: 'Up to 256 voices, each a sample or a multisample with its own filter, envelopes, LFOs and cords. The samples stay in the unit.',
  generator: false, toCommon: (d) => presetToCommon(d, sampleName), fromCommon: (c, base) => presetFromCommon(c, base, sampleName),
};
let lastNames = null;
/** The name of sample n, as far as the unit's names were read. */
const sampleName = (n) => { if (n === undefined) return lastNames ? [...lastNames].map(([k, name]) => [Number(k.split(':')[1]), name]).filter(([, x]) => !EMPTY.test(x)) : []; const x = lastNames?.get(`0:${n}`); return x && !EMPTY.test(x) ? x : null; };
async function readSamples(g) {
  const title = 'Reading sample names';
  try { for (let n = 0; n < P.SAMPLES; n++) { if (g.destroyed) return; if (!(n % 20)) g.setBusy?.(1, `${title} ${n}/${P.SAMPLES}`); g.setSlotName('sample', 0, n, await readSampleName(g, n)); } } finally { lastNames = g.slotNames?.sample ?? null; g.setBusy?.(0); }
}

// ------------------------------------------------------------------ multimode and the master settings
const multi = {
  key: 'multi', page: 'Multimode', icon: '⇶', label: 'Multimode', cols: 3, init: () => P.initMulti(16), params: P.MULTI_PARAMS, namesFrom: ['preset'], name: () => '', autoLoad: true,
  sections: [{ key: 'all', label: 'All channels' }, ...Array.from({ length: 32 }, (_, i) => ({ key: `ch${i + 1}`, label: `Channel ${i + 1}` }))],
  multi: { tab: 'all', label: 'Channels', count: (d) => P.channelsOf(d), section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, columns: [{ label: 'Preset', params: ['Preset'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Submix', params: ['Submix'] }] },
  fetch: async (api) => mapOf(await ask(api.g, message(dev(api.ctx), CMD.askMap), isMap)),
  match: isMap, decode: mapOf, sendParam: (p, v, _d, ctx) => [setMessage(dev(ctx), [[246, p.ch + 1], [p.id, v]])],
  sendAll: { label: 'Send all', title: 'Send all channels', build: (d, ctx) => message(dev(ctx), CMD.map, ...d) },
  toSyx: (d, ctx) => message(dev(ctx), CMD.map, ...d), fromSyx: (msgs) => { const m = msgs.find(isMap); return m ? mapOf(m) : null; },
  note: 'What each MIDI channel plays while the MIDI mode is multi. 32 channels with the MIDI expansion.', generator: false, toCommon: multiToCommon, fromCommon: multiFromCommon,
};
const master = {
  key: 'master', page: 'Master', icon: '⚙', label: 'Master', cols: 3, size: 2 * P.MASTER_IDS.length, init: P.initMaster, params: P.MASTER_PARAMS, namesFrom: ['preset'], name: () => '', autoLoad: true, mainlib: false, generator: false,
  sections: [{ key: 'main', label: 'Setup' }, { key: 'midi', label: 'MIDI' }, { key: 'controls', label: 'Controllers' }, { key: 'effects', label: 'Effects' }],
  fetch: async (api) => {
    const r = await api.g.client.request(askMessage(dev(api.ctx), P.MASTER_IDS), { collect: (_m, raw) => isMaster(raw), complete: (l) => l.length >= P.MASTER_IDS.length, quiet: 700, resolveOnQuiet: true, timeout: 2500 });
    return masterOf(rawsOf(r));
  },
  match: isMaster, decode: (raw) => masterOf([raw]), sendParam: (p, v, _d, ctx) => [setMessage(dev(ctx), [[p.id, v]])],
  toSyx: (d, ctx) => masterMessages(dev(ctx), d), fromSyx: masterOf,
  sendAll: { label: 'Send all', title: 'Send every setting of this page', build: (d, ctx) => masterMessages(dev(ctx), d) },
  note: 'Changed in the unit at once. A setting it does not have is not shown.',
};

// ------------------------------------------------------------------ the page of samples: names
const pages = [{
  key: 'names', label: 'Sample names', icon: '☰',
  view(root, g) {
    let gone = false, busy = false; const box = h('div');
    const run = async () => { if (busy) return; if (!g.connected && !g.demo) { toast('Select the MIDI ports on the Connect page first.', 'warn'); return; } busy = true; render(); try { await readSamples(g); } catch (e) { if (!gone) g.error(e, 'Reading sample names'); } finally { busy = false; if (!gone) render(); } };
    const rename = (n, name) => { g.client.send(nameMessage(dev(g.ctx), CMD.sample, n, name)).then(() => g.setSlotName('sample', 0, n, name)).catch((e) => g.error(e, 'Rename')); };
    const field = { length: 16, chars: CHARS, help: 'Letters, digits and signs' };
    function render() {
      const all = [...(g.slotNames?.sample || [])].map(([k, name]) => [Number(k.split(':')[1]), name]).filter(([, x]) => !EMPTY.test(x)).sort((a, b) => a[0] - b[0]);
      clear(box).append(h('div.card', h('div.row', h('h2', `Samples (${all.length})`), h('span.grow'), h('button.btn.primary', { onclick: run, disabled: busy, title: 'Ask for the names of all 1000 places' }, busy ? 'Reading...' : 'Read names')),
        all.length ? h('div.table-wrap', h('table.list', h('thead', h('tr', h('th', 'Sample'), h('th', 'Name'))), h('tbody', all.map(([n, name]) => h('tr', h('td.mono', `S${num3(n)}`), h('td', nameInput(field, name, (t) => rename(n, t), { label: `Name of sample ${n}` }))))))) : h('p.muted', 'Not read yet.'),
        h('p.small.muted', 'The Samples (SDS) page sends and receives them by these numbers.')));
    }
    const off = g.on?.('names', (k) => { if (k === 'sample' && !busy) render(); });
    root.append(box); render();
    return { destroy() { gone = true; off?.(); } };
  },
}];

// ------------------------------------------------------------------ demo mode: a unit with a few presets and samples
const demoWave = (n) => Int16Array.from({ length: 4000 }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * i * n) / 100) * Math.exp(-i / 1500)));
export function simulate() {
  const id = 0, samples = new Map([[1, 'Demo Wave'], [2, 'Demo Pluck'], [3, 'Demo Hit']]), waves = new Map([[1, demoWave(1)], [2, demoWave(2)], [3, demoWave(5)]]);
  const demo = (name, sample, f) => { let d = P.initPreset(name); P.write(d, 'v', 38, sample, 0); d = f?.(d) ?? d; return d; };
  const st = { id, presets: new Map(), samples, waves, map: P.initMulti(16), master: P.initMaster(), sel: { 223: 0, 224: -1, 225: 0, 226: -1, 227: -1, 246: 1 }, out: null, in: null, dump: null, high: 0 };
  st.presets.set(0, demo('Demo Wave', 1)); st.presets.set(1, demo('Demo Filter', 2, (d) => { P.write(d, 'v', 82, 1, 0); P.write(d, 'v', 83, 120, 0); P.write(d, 'v', 84, 40, 0); P.write(d, 'v', 146, 50, 0); }));
  st.presets.set(2, demo('Demo Split', 1, (d) => { let x = P.addVoice(d, P.voiceBytes(d, 0)); P.write(x, 'v', 47, 59, 0); P.write(x, 'v', 45, 60, 1); P.write(x, 'v', 38, 3, 1); x = P.addZone(x, 0); P.write(x, 'z', 38, 2, 0, 1); x = P.addLink(x); P.write(x, 'l', 23, 1, 0); P.write(x, 'l', 24, -12, 0); return x; }));
  P.multiSet(st.map, 0, 0, 0); P.multiSet(st.map, 1, 0, 2);
  const cur = () => st.presets.get(st.sel[223]);
  const kindOf = (n) => (n <= 21 ? 'p' : P.LINK_IDS.includes(n) ? 'l' : n >= 37 && n <= 182 ? (st.sel[226] >= 0 && P.ZONE_IDS.includes(n) ? 'z' : 'v') : null);
  const atOf = (k) => ({ p: [], l: [st.sel[224]], v: [st.sel[225]], z: [st.sel[225], st.sel[226]] }[k]);
  const there = (d, k) => !!d && (k === 'p' || (k === 'l' ? st.sel[224] >= 0 && st.sel[224] < P.linksOf(d) : st.sel[225] >= 0 && st.sel[225] < P.voicesOf(d) && (k === 'v' || st.sel[226] < P.voices(d)[st.sel[225]].zones)));
  function set(n, v) {
    if (n in st.sel) { st.sel[n] = v; if (n === 223) { st.sel[225] = 0; st.sel[224] = st.sel[226] = st.sel[227] = -1; } if (n === 224) st.sel[225] = 0; if (n === 225) st.sel[224] = -1; if (n === 224 || n === 225) st.sel[226] = -1; return; }
    if (n >= 247 && n <= 250) { const c = st.sel[246] - 1; if (c >= 0 && c < P.channelsOf(st.map)) P.multiSet(st.map, c, n - 247, v); return; }
    if (MASTER.has(n)) { P.masterSet(st.master, n, v); return; }
    const k = kindOf(n), d = cur(); if (k && there(d, k)) P.write(d, k, n, v, ...atOf(k));
  }
  function get(n) { if (n in st.sel) return st.sel[n]; if (n >= 247 && n <= 250) return P.multiGet(st.map, st.sel[246] - 1, n - 247); if (MASTER.has(n)) return P.masterGet(st.master, n); const k = kindOf(n), d = cur(); return k && there(d, k) ? P.read(d, k, n, ...atOf(k)) : null; }
  const l7 = (v, n) => Array.from({ length: n }, (_, i) => (v >> (7 * i)) & 127), hand = (sub, n) => u8([0xf0, 0x7e, 0, sub, n & 127, 0xf7]);
  const packet = (x, n) => { const m = [0x7e, 0, 2, n & 127, ...Array.from({ length: 40 }, (_, i) => { const v = ((x[n * 40 + i] ?? 0) + 32768) & 0xffff; return [(v >> 9) & 127, (v >> 2) & 127, (v << 5) & 0x60]; }).flat()]; return u8([0xf0, ...m, m.reduce((a, b) => a ^ b) & 127, 0xf7]); };
  function dump(b) {
    if (b[1] === 0x7e && b[3] === 3) { const n = n14(b, 4), x = waves.get(n); if (!x) return [hand(0x7d, 0)]; st.out = { x, next: 0 }; return [u8([0xf0, 0x7e, 0, 1, ...l7(n, 2), 16, ...l7(22676, 3), ...l7(x.length, 3), ...l7(0, 3), ...l7(x.length - 1, 3), 0x7f, 0xf7])]; }
    if (b[3] === 0x7f && st.out) { const { x, next } = st.out; if (next * 40 >= x.length) { st.out = null; return []; } st.out.next++; return [packet(x, next)]; }
    if (b[3] === 1) { st.in = { n: n14(b, 4), x: new Int16Array(b[10] | (b[11] << 7) | (b[12] << 14)), next: 0 }; return [hand(0x7f, 0)]; }
    if (b[3] === 2 && st.in) { const { x, n } = st.in, p = st.in.next++; for (let i = 0; i < 40 && p * 40 + i < x.length; i++) x[p * 40 + i] = ((b[5 + 3 * i] << 9) | (b[6 + 3 * i] << 2) | (b[7 + 3 * i] >> 5)) - 32768; if ((p + 1) * 40 >= x.length) { waves.set(n, x); if (!samples.has(n)) samples.set(n, 'Untitled Sample'); st.in = null; } return [hand(0x7f, b[4])]; }
    return [];
  }
  return {
    state: st,
    handle(raw) {
      const b = u8(raw), s = b[0] & 0xf0;
      if (s === 0xb0) { if (b[1] === 32) st.high = b[2]; return []; }
      if (s === 0xc0) { const n = st.high * 128 + b[1]; if (st.presets.has(n)) P.multiSet(st.map, b[0] & 15, 0, n); return []; }
      if (b[0] !== 0xf0) return [];
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [u8([0xf0, 0x7e, id, 6, 2, 0x18, 1, 4, 8, 5, 0x34, 0x2e, 0x30, 0x30, 0xf7])];
      if (b[1] === 0x7e) return dump(b);
      if (!(b[1] === 0x18 && b[2] === 0x21 && b[4] === 0x55) || (b[3] !== id && b[3] !== ALL)) return [];
      const n = n14(b, 6), next = () => { const x = st.dump; if (!x) return []; if (x.next < x.l.length) return [x.l[x.next++]]; st.dump = null; return []; };
      switch (b[5]) {
        case CMD.set: for (const [k, v] of pairsOf(b)) set(k, v); return [];
        case CMD.ask: return Array.from({ length: b[6] }, (_, i) => n14(b, 7 + 2 * i)).map((k) => [k, get(k)]).filter(([, v]) => v !== null).map((x) => { const r = setMessage(id, [x]); r[r.length - 2] = 127; return r; });
        case CMD.askName: return [nameMessage(id, CMD.name, n, st.presets.has(n) ? P.nameOf(st.presets.get(n)) : 'Empty Preset')];
        case CMD.name: if (st.presets.has(n)) P.setName(st.presets.get(n), text(b.subarray(8, 24))); return [];
        case CMD.askSample: return [nameMessage(id, CMD.sample, n, samples.get(n) ?? 'Empty Sample')];
        case CMD.sample: if (samples.has(n)) samples.set(n, text(b.subarray(8, 24)).trimEnd()); return [];
        case CMD.copy: { const to = n14(b, 8), d = st.presets.get(n); if (!d || to >= P.PRESETS) return [message(id, CMD.cancel, 0)]; st.presets.set(to, Uint8Array.from(d)); return []; }
        case CMD.askMap: return [message(id, CMD.map, ...st.map)];
        case CMD.map: if (isMap(b)) st.map = mapOf(b); return [];
        case CMD.askOld: case CMD.dump: case CMD.end: {
          const old = b[5] === CMD.askOld;
          if (old || b[6] === DUMP.ask) { const p = old ? n : n14(b, 7), d = st.presets.get(p); if (!d) return [message(id, CMD.cancel)]; st.dump = { l: presetMessages(id, p, d, old), next: 0 }; return next(); }
          if (isHead(b)) st.in7 = [b]; else st.in7?.push(b);
          const x = isEnd(b) && presetsOf(st.in7 ?? [])[0]; if (x) {
            P.voices(x.data).forEach((q, v) => { if (P.read(x.data, 'v', 61, v) > 8191) P.write(x.data, 'v', 61, 0, v); if (q.zones > 1) P.write(x.data, 'z', 44, P.read(x.data, 'z', 44, v, 0), v, 0); }); // as the OS takes a dump
            st.presets.set(x.n, x.data); st.in7 = null;
          }
          return [answer(b)].filter(Boolean);
        }
        case CMD.taken: case CMD.takenOld: return next();
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ monitor text
function describe(m) {
  if (!(m?.[0] === 0xf0 && m[1] === 0x18 && m[2] === 0x21 && m[4] === 0x55)) return null;
  const n = m.length > 8 ? n14(m, 6) : 0;
  switch (m[5]) {
    case CMD.set: return `EOS: ${pairsOf(m).map(([id, v]) => `${id} = ${v}`).slice(0, 6).join(', ')}`;
    case CMD.ask: return `EOS: request for ${m[6]} parameters`;
    case CMD.name: return `EOS: preset ${place(n)} "${nameIn(m)}"`; case CMD.askName: return `EOS: request for the name of ${place(n)}`;
    case CMD.sample: return `EOS: sample S${num3(n)} "${nameIn(m)}"`; case CMD.askSample: return `EOS: request for the name of S${num3(n)}`;
    case CMD.dump: return m[6] === DUMP.ask ? `EOS: request for preset ${place(n14(m, 7))}` : m[6] === DUMP.head ? `EOS: preset ${place(n14(m, 7))} begins` : m[6] === DUMP.oldHead ? 'EOS: preset begins' : `EOS: preset, part ${m[6] === DUMP.data ? n14(m, 7) : m[7]}${isData(m) && !sound(m) ? ', damaged' : ''}`;
    case CMD.askOld: return `EOS: request for preset ${place(n)}`; case CMD.map: return 'EOS: multimode map'; case CMD.askMap: return 'EOS: request for the multimode map'; case CMD.copy: return `EOS: copy ${place(n)} to ${place(n14(m, 8))}`;
    case CMD.again: case CMD.againOld: return 'EOS: part damaged, again'; case CMD.taken: case CMD.takenOld: return 'EOS: part taken'; case CMD.end: return 'EOS: end of the preset'; case CMD.wait: return 'EOS: wait'; case CMD.cancel: return 'EOS: refused';
    default: return `EOS: command ${m[5].toString(16).padStart(2, '0')}`;
  }
}
const MEMBERS = ['E4', 'E64', 'E4K', 'E64FX', 'E4XT', 'E4X', 'E6400', 'E4XT Ultra', 'E6400 Ultra'];
const REQUESTS = new Set([CMD.ask, CMD.askName, CMD.askSample, CMD.askMap, CMD.askOld]), isRequest = (m) => isE4(m) && (REQUESTS.has(m[5]) || (m[5] === CMD.dump && m[6] === DUMP.ask));
const WRITES = new Set([CMD.set, CMD.name, CMD.sample, CMD.map]), isContent = (m) => isPart(m) || (isE4(m) && WRITES.has(m[5]));
const presetStep = (n) => ({
  label: `Preset ${place(n)}`, group: `Presets ${place(n - (n % BANK))}-${num3(n - (n % BANK) + BANK - 1)}`, entry: `Presets ${place(n - (n % BANK))}-${num3(n - (n % BANK) + BANK - 1)}`, optional: true, silentOk: true, timeout: 2500, quiet: 2500, seconds: 0.1,
  bytes: (ctx) => (unit.old ? message(dev(ctx), CMD.askOld, ...w(n)) : message(dev(ctx), CMD.dump, DUMP.ask, ...w(n))),
  accept: (m) => isHead(m) || (isData(m) && sound(m)) || isEnd(m), end: (m) => isEndOrNo(m) && m[5] === CMD.cancel, expect: (got) => isEndOrNo(got.at(-1)) && got.at(-1)[5] === CMD.end,
});

const def = {
  coverage: 'Reads, edits and stores whole presets, the multimode channels and the master settings. Renames samples; sends and receives samples. Checked with its own EOS 4.70 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x18], deviceIdDefault: ALL },
  identity: { manufacturer: [0x18], family: [1, 4] },
  describeIdentity: (m) => (m[1] === 0x7e && m[3] === 6 && m[4] === 2 && m[5] === 0x18 && m[6] === 1 && m[7] === 4 ? `${MEMBERS[m[8]] ?? 'Emulator IV family'} (remote protocol ${text(m.slice(10, 14))})` : null),
  minGap: 5, answer,
  unitSetup: [
    { name: 'Presets and samples', value: 'A bank loaded', where: 'Load a bank from disk on the unit', need: 'having presets to read.', more: 'The memory is empty after switching on, unless the unit autoloads a bank. Save the bank to disk to keep changes.' },
    { name: 'Rcv Program Change', value: 'on', where: 'Master, MIDI, Prefs2', need: 'Play: selecting presets from here.', more: 'The Master page here sets it too.' },
    { name: 'Magic load preset', value: 'off', where: 'Master, MIDI, Prefs2', need: 'selecting presets safely.', more: 'When set, a program change to that preset and another one load a bank from disk over the memory. The Master page here sets it too.' },
  ],
  recognise: (m) => isHead(m) || isMap(m) || isName(m, CMD.name) || isMaster(m), isOwn: (m) => isE4(m), isRequest,
  skipOnSend: (m) => (isE4(m) && !isContent(m) ? 'a request or answer, nothing to store' : isEndOrNo(m) && m[5] === CMD.cancel ? 'an answer, nothing to store' : null),
  rewriteOnSend: (m, ctx) => { if (!(m[1] === 0x18 && m[2] === 0x21) || m[3] === dev(ctx)) return null; const x = Uint8Array.from(m); x[3] = dev(ctx); return [x]; },
  awaitOnSend: (m) => { if (!isHead(m) && !isData(m)) return null; const old = m[6] === DUMP.oldHead || m[6] === DUMP.oldData; return { answer: (a) => a[1] === 0x18 && a[2] === 0x21 && a[4] === 0x55 && (old ? [CMD.takenOld, CMD.againOld, CMD.cancel] : [CMD.taken, CMD.again, CMD.cancel]).includes(a[5]), ok: (a) => a[5] === (old ? CMD.takenOld : CMD.taken), timeout: 3000 }; },
  tidySend: (msgs, ctx) => presetsOf(msgs).reduce((l, x) => { const more = longDelays(dev(ctx), x.n, x.data); if (more.length) l.splice(l.indexOf(x.msgs.at(-1)) + 1, 0, ...more); return l; }, [...msgs]),
  sendQuestion: (msgs) => { const l = presetsOf(msgs).map((x) => place(x.n)); return l.length ? { title: 'Replace presets', text: `This replaces ${l.length > 6 ? `${l.slice(0, 5).join(', ')} and ${l.length - 5} more presets` : l.join(', ')} in the unit's memory.`, ok: 'Replace' } : null; },
  describe, simulate,
  libraryItems: (msgs) => {
    const items = presetsOf(msgs).map((x, i) => ({ key: `p${i}`, label: place(x.n), name: P.nameOf(x.data), object: 'preset', data: x.data, msgs: x.msgs }));
    const map = msgs.find(isMap); if (map) items.push({ key: 'map', label: 'Multimode', name: '', object: 'multi', data: mapOf(map), msgs: [map] });
    const set = masterOf(msgs); if (set) items.push({ key: 'master', label: 'Master', name: '', object: 'master', data: set, msgs: msgs.filter(isMaster) });
    msgs.filter((m) => isName(m, CMD.sample)).forEach((m, i) => items.push({ key: `s${i}`, label: `Name of S${num3(n14(m, 6))}`, name: nameIn(m), object: null, msgs: [m] }));
    return items;
  },
  fullDump: [
    { label: 'Multimode', bytes: (ctx) => message(dev(ctx), CMD.askMap), accept: isMap, expect: 1, timeout: 3000, seconds: 0.2 },
    { label: 'Master', bytes: (ctx) => askMessage(dev(ctx), P.MASTER_IDS), accept: isMaster, expect: (got) => got.length >= P.MASTER_IDS.length, quiet: 700, timeout: 3000, seconds: 1 },
    ...Array.from({ length: P.PRESETS }, (_, n) => presetStep(n)),
  ],
  requests: [{ label: 'Multimode', bytes: (ctx) => message(dev(ctx), CMD.askMap) }],
  objects: [preset, multi, master], pages,
  midiNotes: ['Presets 000-999: CC 0 (0), CC 32 (number / 128) and a program change.', 'Samples 000-999 go both ways by the Sample Dump Standard; the unit answers a request after about 3 seconds.'],
};
def._test = { live, unit, apply, sampleName, setNames: (m) => { lastNames = m; } };
export default def;
