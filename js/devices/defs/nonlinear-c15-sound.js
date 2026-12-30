// A sound of the Nonlinear Labs C15 as bytes, and its XML: presets, banks (.xml) and backups. docs/devices/nonlinear-labs-c15.md.
// Bytes: a head of 16, for each parameter its value, its modulation amount (64 bit floats) and its macro control (a byte), then the texts as JSON.
import { GROUPS, ROWS, START_II } from './nonlinear-c15-data.js';
import { listOf } from './nonlinear-c15-texts.js';

export const VERSION = 17, OLDEST = 6, TYPES = ['Single', 'Split', 'Layer'], MACROS = ['A', 'B', 'C', 'D', 'E', 'F'], MACRO_IDS = [243, 244, 245, 246, 369, 371], PEDALS = [254, 259, 264, 269], RIBBONS = [284, 289, 409, 411], BENDER = 274, TOUCH = 279;
/** Every parameter of a sound: { id, row, group, part, lo } in the order of the C15's own files. */
export const PARAMS = ['Global', 'I', 'II'].flatMap((part) => ROWS.filter((r) => (GROUPS[r[1]][0] === 'Global') === (part === 'Global')).map((r) => ({ id: `${part}-${r[0]}`, n: r[0], part, group: GROUPS[r[1]], label: r[2], scale: r[3], start: part === 'II' ? START_II[r[0]] ?? r[4] : r[4], bip: !!r[5], lo: r[5] ? -1 : 0, steps: r[6], mod: r.length > 7 ? { scale: r[7], steps: r[8] } : null })));
/** Pedals and ribbons, and what they send, count from -1 when they return to the centre. */
const CENTRE = new Set([...PEDALS, ...RIBBONS, 398, 399, 400, 401, 404, 405, 410, 412]); for (const p of PARAMS) if (p.part === 'Global' && CENTRE.has(p.n)) p.lo = -1;
export const INDEX = new Map(PARAMS.map((p, i) => [p.id, i])), at = (id) => INDEX.get(id);
const N = PARAMS.length, HEAD = 16, VALUES = HEAD, AMOUNTS = VALUES + 8 * N, SOURCES = AMOUNTS + 8 * N, EXTRA = SOURCES + N, MODES = EXTRA + 7 * 8; export const TEXTS = MODES + 12;
// extra fields of some parameters: [place, what the file calls it]; the first seven are floats, the others bytes
const FIELDS = new Map([...PEDALS.flatMap((n, i) => [[`${n}pedalFunction`, i], [`${n}pedalMode`, 7 + i]]), [`${BENDER}globalPitchUp`, 4], [`${BENDER}globalPitchDown`, 5], [`${TOUCH}globalPitch`, 6], ...RIBBONS.flatMap((n, i) => [[`${n}ribbon-return-mode`, 11 + i], [`${n}ribbon-touch-behaviour`, 15 + i]])]);
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength), utf = new TextEncoder(), text = new TextDecoder();
export const get = (d, i) => view(d).getFloat64(VALUES + 8 * i, true), amount = (d, i) => view(d).getFloat64(AMOUNTS + 8 * i, true), source = (d, i) => d[SOURCES + i];
// (a macro control can take a value past its ends: the C15 keeps such a number, and so do we)
const inside = (p, v) => (Number.isFinite(v) ? (p.mod ? Math.max(-9, Math.min(9, v)) : Math.max(p.lo, Math.min(1, v))) : p.start);
export const seen = (d, i) => Math.max(PARAMS[i].lo, Math.min(1, get(d, i)));
export const set = (d, i, v) => { view(d).setFloat64(VALUES + 8 * i, inside(PARAMS[i], v), true); return d; };
export const setAmount = (d, i, v) => { view(d).setFloat64(AMOUNTS + 8 * i, Math.max(-1, Math.min(1, v || 0)), true); return d; };
export const setSource = (d, i, s) => { d[SOURCES + i] = s >= 0 && s <= 6 ? s : 0; return d; };
/** An extra field by its place: 0-3 function of a pedal (0, 0.5, 1), 4-6 global pitch, 7-10 pedal, 11-14 ribbon returns, 15-18 ribbon touch. */
export const field = (d, k) => (k < 7 ? view(d).getFloat64(EXTRA + 8 * k, true) : d[MODES + k - 7]);
export const setField = (d, k, v) => { if (k < 7) view(d).setFloat64(EXTRA + 8 * k, Math.max(k < 4 ? 0 : -1, Math.min(1, v || 0)), true); else d[MODES + k - 7] = Math.max(0, Math.min(k < 11 ? 2 : 1, v | 0)); return d; };
/** Whether a pedal or a ribbon returns to the centre: its value then goes from -1 to 1. */
export const centred = (d, i) => { const { n, part } = PARAMS[i]; if (part !== 'Global') return false; const p = PEDALS.indexOf(n), r = RIBBONS.indexOf(n); return p >= 0 ? field(d, 7 + p) === 2 : r >= 0 && field(d, 11 + r) === 1; };
/** Moves a macro control; its targets move with it, each by its amount. */
export function moveMacro(d, k, v) { const m = at(`Global-${MACRO_IDS[k]}`), by = v - get(d, m); if (!by) return d; set(d, m, v); PARAMS.forEach((p, i) => { if (p.mod && source(d, i) === k + 1) set(d, i, get(d, i) + by * amount(d, i) * (p.bip ? 2 : 1)); }); return d; }
/** A ribbon that stays where it is left moves one macro control only: an amount takes the place of the others. */
const RIBBON_OF = new Map(PARAMS.map((p, i) => [p, i]).filter(([p]) => p.group[1] === 'MCM' && p.label.startsWith('Ribbon')).map(([p, i]) => [i, Number(p.label[7]) - 1]));
/** The split points of the two parts are neighbours, unless a sound came with others. */
const SPLIT = [at('I-356'), at('II-356')], NEXT = 1 / 60;
/** Sets a value as the C15 does it: macro controls move their targets, split points and ribbon amounts follow their rules. */
export function turn(d, i, v) {
  const p = PARAMS[i], k = p.part === 'Global' ? MACRO_IDS.indexOf(p.n) : -1, s = SPLIT.indexOf(i), r = RIBBON_OF.get(i); if (k >= 0) return moveMacro(d, k, v);
  if (s >= 0) { const near = Math.abs(get(d, SPLIT[1]) - Math.min(1, get(d, SPLIT[0]) + NEXT)) < 1e-3; set(d, i, v); if (near) set(d, SPLIT[1 - s], Math.max(0, Math.min(1, v + (s ? -NEXT : NEXT)))); return d; }
  if (r !== undefined && v && !field(d, 11 + r)) for (const [j, q] of RIBBON_OF) if (q === r && j !== i) set(d, j, 0); return set(d, i, v);
}
/** Unison has 24 voices in a Single sound, 12 for each part of the others. */
export const voicesOf = (d) => (typeOf(d) ? 12 : 24);
export const typeOf = (d) => d[0], setType = (d, t) => { d[0] = t; return d; };
export const wordsOf = (d) => { try { return JSON.parse(text.decode(d.subarray(TEXTS))); } catch { return {}; } };
/** The same sound with other texts. The texts are filled up with spaces to whole kilobytes: most sounds have one length. */
export function withWords(d, change) { const t = utf.encode(JSON.stringify({ ...wordsOf(d), ...change })), o = new Uint8Array(TEXTS + 1024 * Math.ceil(t.length / 1024)).fill(32); o.set(d.subarray(0, TEXTS)); o.set(t, TEXTS); return o; }
const LAYERS = new Set([356, 396, 397]), SHARED = [249, 250, 252, 253, 364, 365, 366, 367], EFFECTS = new Set(['Flang', 'Cab', 'Gap Filt', 'Echo', 'Reverb']), M = { volume: at('Global-247'), tune: at('Global-248'), mix: at('Global-428') };
/** The effects belong to their chain, not to the part: a Single sound has both chains too. */
export const isEffect = (p) => EFFECTS.has(p.group[1]);
const LAYER_ONLY = new Set([396, 397, 346, 350, 352]), DUAL_ONLY = new Set([358, 360, 395]);
/** Whether a parameter does something in a sound of this type. */
export const used = (p, type) => (p.part === 'Global' ? p.n !== 428 || !type : !((p.part === 'II' && !type && !isEffect(p)) || (p.part === 'II' && type === 2 && SHARED.includes(p.n)) || (p.n === 356 && type !== 1) || (LAYER_ONLY.has(p.n) && type !== 2) || (DUAL_ONLY.has(p.n) && !type)));
const copy = (d, j, i) => { set(d, i, get(d, j)); setSource(d, i, source(d, j)); setAmount(d, i, amount(d, j)); }, copyPart = (d, from, to) => PARAMS.forEach((p, i) => { if (p.part === to && !LAYERS.has(p.n) && !isEffect(p)) copy(d, at(`${from}-${p.n}`), i); });
const fresh = (d, ok) => PARAMS.forEach((p, i) => { if (ok(p)) { set(d, i, p.start); setSource(d, i, 0); setAmount(d, i, 0); } });
/**
 * Another type, as the C15 does it (held against its program). keep: the part that a Single sound is made of. Master volume and FX Mix of a Single sound are the
 * volumes of the two parts of the others: the mix m gives chain I the gain 1 - m*m and chain II the gain m*(2 - m); a gain is a volume value squared.
 */
export function convert(o, type, keep = 'I') {
  const was = typeOf(o), d = Uint8Array.from(o), w = wordsOf(d), both = (n) => [at(`I-${n}`), at(`II-${n}`)], volume = both(358), tune = both(360), voices = both(249); if (type === was) return d; setType(d, type);
  if (!type) {
    const [a, b] = volume.map((i) => get(o, i) ** 2), mix = a === b ? 0.5 : a ? (1 - Math.sqrt(1 - b / a * (1 - b / a))) / (1 - b / a) : 1, [mine, share] = keep === 'II' ? [b, mix * (2 - mix)] : [a, 1 - mix * mix], k = keep === 'II' ? 1 : 0;
    if (k) copyPart(d, 'II', 'I'); if (k && was === 2) for (const n of SHARED) { const i = at(`I-${n}`); set(d, i, get(o, i)); setSource(d, i, source(o, i)); setAmount(d, i, amount(o, i)); }
    set(d, voices[0], Math.round(get(o, voices[was === 2 ? 0 : k]) * 11) / 23); set(d, M.volume, share ? Math.sqrt(mine / share) : 0); set(d, M.mix, a || b ? mix : 0); if (!k || was === 2) set(d, M.tune, get(o, tune[k])); // (from part II of a Split sound the C15 does not take the tune)
    fresh(d, (p) => (p.part === 'II' && !isEffect(p)) || (p.part === 'I' && [356, 358, 360, 396, 397, 395, ...(k ? [354, 362] : [])].includes(p.n))); return withWords(d, { I: '', II: '', name: (k ? w.II : w.I) || w.name });
  }
  if (!was) {
    copyPart(d, 'I', 'II'); const v = get(o, M.volume), m = get(o, M.mix); fresh(d, (p) => p.part !== 'Global' && LAYERS.has(p.n)); set(d, volume[0], v * Math.sqrt(1 - m * m)); set(d, volume[1], v * Math.sqrt(m * (2 - m))); for (const i of tune) set(d, i, get(o, M.tune)); set(d, M.volume, 0.5); set(d, M.tune, 0); set(d, M.mix, 0);
    set(d, at('II-354'), 1); set(d, at('II-362'), 1); for (const i of voices) set(d, i, Math.min(11, Math.round(get(o, voices[0]) * 23)) / 11);
  }
  else fresh(d, (p) => p.n === 395 && p.part !== 'Global');
  if (type === 2) fresh(d, (p) => (p.part === 'II' && SHARED.includes(p.n)) || (p.part !== 'Global' && p.n === 356)); else if (was) { for (const n of SHARED) copy(d, ...both(n)); fresh(d, (p) => p.part !== 'Global' && (p.n === 396 || p.n === 397)); } return withWords(d, { I: w.I || w.name, II: w.II || w.name });
}
export const nameOf = (d) => wordsOf(d).name ?? '';
export const withName = (d, name) => withWords(d, { name });
/** The comment of a preset: one of its attributes. */
export const commentOf = (d) => (wordsOf(d).more ?? []).find(([k]) => k === 'Comment')?.[1] ?? '';
export const withComment = (d, text) => { const more = (wordsOf(d).more ?? []).filter(([k]) => k !== 'Comment'); return withWords(d, { more: text ? [...more, ['Comment', text]] : more }); };
export function init(name = 'Init') {
  const d = new Uint8Array(TEXTS); PARAMS.forEach((p, i) => set(d, i, p.start));
  return withWords(d, { name, I: '', II: '', macros: MACROS.map(() => ['', '']), more: [] });
}
export const clean = (t, n = 60) => Array.from(String(t ?? '')).filter((c) => c >= ' ' && c !== '\x7f').join('').slice(0, n);

// ------------------------------------------------------------------ XML
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const plain = (t) => String(t).replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? (Number(e[1] === 'x' ? `0${e.slice(1)}` : e.slice(1)) < 0x110000 ? String.fromCodePoint(Number(e[1] === 'x' ? `0${e.slice(1)}` : e.slice(1))) : '') : ENT[e] ?? m));
const safe = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const inner = (x, tag) => { const m = new RegExp(`<${tag}(?: [^>]*)?>([^]*?)</${tag}>`).exec(x); return m ? plain(m[1]) : ''; };
const PARAM = /<parameter id="([^"]+)"[^>]*>([^]*?)<\/parameter>/g, TAG = /<([\w-]+)>([^<]*)<\/\1>/g;
const LIM = 10 / 21, one = (...n) => new Set(n), CHIRP = one(303, 304), RELEASE = one(16, 35, 50), ATTACK = one(15, 34, 49), TRACK = one(55, 85, 117), WIDE = one(125, 131, 142, 250), OFFSETS = new Set([391, ...Array.from({ length: 11 }, (_, i) => 313 + i)]);
/** Values from files of older systems, as the C15 itself brings them to the present ones (all proven with its program). */
function modern(p, v, ver, dual) {
  const { n, part } = p; if (part === 'Global') { if (ver < 15 && OFFSETS.has(n)) { const c = v * (ver < 12 ? 800 : 1200), a = Math.abs(c); return Math.sign(c) * (a < 100 ? a / 100 * LIM : LIM + (a - 100) / 1100 * (1 - LIM)); } return v; }
  if (CHIRP.has(n)) return 0.5 + v / 2; if (ver === 13 && RELEASE.has(n)) return v - 1; if (ver < 13 && (RELEASE.has(n) || ATTACK.has(n))) return -v;
  if (ver < 12 && TRACK.has(n)) return v * 0.525; if (ver < 12 && WIDE.has(n)) return v / 2;
  if (n === 356 && ver < 10) return (ver < 9 ? v * 59 / 60 : v) + (part === 'II' ? 1 / 60 : 0); if (n === 249 && ver < 8 && dual) return v * 11 / 23; return v;
}
/** One <preset> as a sound. */
export function readPreset(x, version = VERSION) {
  const head = x.slice(0, x.indexOf('<parameter-groups>')), type = TYPES.indexOf(inner(head, 'type')), d = init(), macros = MACROS.map(() => ['', '']); setType(d, Math.max(0, type));
  for (const m of x.matchAll(PARAM)) {
    const i = at(m[1]); if (i === undefined) continue; const p = PARAMS[i];
    for (const [, tag, t] of m[2].matchAll(TAG)) {
      if (tag === 'value') set(d, i, version < VERSION ? modern(p, Number(t), version, type > 0) : Number(t));
      else if (tag === 'modSrc') setSource(d, i, Number(t)); else if (tag === 'modAmount') setAmount(d, i, Number(t) * ((version < 17 && CHIRP.has(p.n)) || (version < 12 && p.n === 250) ? 0.5 : 1));
      else if (tag === 'givenName' || tag === 'info') { const k = MACRO_IDS.indexOf(p.n); if (k >= 0) macros[k][tag === 'info' ? 1 : 0] = plain(t); } else { const f = FIELDS.get(`${p.n}${tag}`); if (f !== undefined && p.part === 'Global') setField(d, f, Number(t)); }
    }
  }
  const more = [...head.matchAll(/<attribute name="([^"]*)">([^<]*)<\/attribute>/g)].map((m) => [plain(m[1]), plain(m[2])]);
  return withWords(d, { name: inner(head, 'name'), I: inner(head, 'vg-I-name'), II: inner(head, 'vg-II-name'), uuid: inner(head, 'uuid'), macros, more });
}
/** Numbers as the C15 writes them. */
const num = (v) => String(v === 0 ? 0 : v);
const BY_GROUP = (() => { const m = new Map(); PARAMS.forEach((p, i) => { const k = `${p.part}-${p.group[1]}`; if (!m.has(k)) m.set(k, []); m.get(k).push(i); }); return m; })();
const FIELD_LIST = (() => { const m = new Map(); for (const [k, place] of FIELDS) { const [, n, tag] = /^(\d+)(.*)$/.exec(k); if (!m.has(+n)) m.set(+n, []); m.get(+n).push([tag, place]); } return m; })();
export function presetLines(d, { uuid, pos = null, version = false }) {
  const w = wordsOf(d), L = [`<preset${version ? ` version="${VERSION}"` : ''}${pos === null ? '' : ` pos="${pos}"`}>`, ` <name>${safe(w.name || 'New preset')}</name>`, ` <uuid>${safe(uuid ?? w.uuid ?? '')}</uuid>`, ` <type>${TYPES[typeOf(d)]}</type>`, ` <vg-I-name>${safe(w.I ?? '')}</vg-I-name>`, ` <vg-II-name>${safe(w.II ?? '')}</vg-II-name>`, ' <attributes>'];
  for (const [k, v] of w.more ?? []) L.push(`  <attribute name="${safe(k)}">${safe(v)}</attribute>`); L.push(' </attributes>', ' <parameter-groups>');
  for (const [g, list] of BY_GROUP) {
    L.push(`  <parameter-group id="${g}">`);
    for (const i of list) {
      const p = PARAMS[i]; L.push(`   <parameter id="${p.id}">`, `    <value>${num(get(d, i))}</value>`); if (p.mod) L.push(`    <modSrc>${source(d, i)}</modSrc>`, `    <modAmount>${num(amount(d, i))}</modAmount>`);
      if (p.part === 'Global') { const k = MACRO_IDS.indexOf(p.n); if (k >= 0) L.push(`    <givenName>${safe(w.macros?.[k]?.[0] ?? '')}</givenName>`, `    <info>${safe(w.macros?.[k]?.[1] ?? '')}</info>`); for (const [tag, f] of FIELD_LIST.get(p.n) ?? []) L.push(`    <${tag}>${num(field(d, f))}</${tag}>`); }
      L.push('   </parameter>');
    }
    L.push('  </parameter-group>');
  }
  L.push(' </parameter-groups>', '</preset>'); return L;
}
const TOP = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const writePreset = (d, uuid) => TOP + presetLines(d, { uuid, version: true }).join('\n') + '\n';
/** A bank: { name, uuid, comment, presets: [sound] }. */
export function writeBank(b, now = new Date()) {
  const ids = b.presets.map((d) => wordsOf(d).uuid || newUuid()), seen = new Set(); ids.forEach((u, i) => { if (seen.has(u)) ids[i] = newUuid(); seen.add(ids[i]); });
  const L = [`${TOP}<bank version="${VERSION}">`, ` <bank-serialize-date>${now.toISOString().replace(/\.\d+Z/, 'Z')}</bank-serialize-date>`, ` <name>${safe(b.name || 'New Bank')}</name>`, ` <uuid>${safe(b.uuid || newUuid())}</uuid>`, ' <x>0</x>', ' <y>0</y>', ` <selected-preset>${safe(ids[0] ?? '')}</selected-preset>`, ' <attached-to-bank></attached-to-bank>', ' <attach-direction></attach-direction>', ' <preset-order>', ...ids.map((u) => `  <uuid>${safe(u)}</uuid>`), ' </preset-order>', ' <attributes>', ...(b.comment ? [`  <attribute name="Comment">${safe(b.comment)}</attribute>`] : []), ' </attributes>', ` <last-changed-timestamp>${Math.floor(now / 1000)}</last-changed-timestamp>`];
  b.presets.forEach((d, pos) => { for (const l of presetLines(d, { uuid: ids[pos], pos })) L.push(` ${l}`); }); L.push('</bank>'); return L.join('\n') + '\n';
}
export const newUuid = () => globalThis.crypto.randomUUID();
/** Finds the banks of a file: a bank, a preset or an unpacked backup. A sound is read when it is asked for. Null when it is no file of a C15. */
export function readFile(x) {
  if (!/^\uFEFF?\s*(<\?xml[^>]*>)?\s*<(bank|preset|preset-manager|nonlinear-world)\b/.test(x.slice(0, 400))) return null; const root = /<(bank|preset-manager|preset)\b([^>]*)>/.exec(x); if (!root) return null;
  const version = Number(/version="(\d+)"/.exec(root[2])?.[1] ?? /file-version="(\d+)"/.exec(x)?.[1] ?? 0); if (!version) return null;
  const why = version > VERSION ? 'This file is from a newer system of the C15 than this editor knows (26.34).' : version < OLDEST ? 'This file is from a very old system. Import it on the C15, then export it again.' : ''; if (why) return { version, why, banks: [] };
  const sounds = (part) => { const r = []; let i = 0; while ((i = part.indexOf('<preset', i)) >= 0) { const c = part[i + 7]; if (c !== ' ' && c !== '>') { i += 7; continue; } const e = part.indexOf('</preset>', i); if (e < 0) break; const s = part.slice(i, e + 9); r.push({ name: inner(s.slice(0, 3000), 'name'), type: inner(s.slice(0, 6000), 'type'), read: () => readPreset(s, version) }); i = e + 9; } return r; };
  if (root[1] === 'preset') return { version, single: true, banks: [{ name: '', presets: sounds(x) }] };
  const parts = x.split(/<bank(?= |>)/).slice(1).map((p) => p.slice(0, p.indexOf('</bank>') < 0 ? undefined : p.indexOf('</bank>')));
  return { version, banks: parts.map((p) => { const h = p.slice(0, p.search(/<preset[ >]/) < 0 ? undefined : p.search(/<preset[ >]/)); return { name: inner(h, 'name'), uuid: inner(h, 'uuid'), comment: plain(/<attribute name="Comment">([^<]*)</.exec(h)?.[1] ?? ''), presets: sounds(p) }; }) };
}
/** Whether a value is a place of a list on this parameter. */
export const isList = (p) => !!listOf(p.scale);
