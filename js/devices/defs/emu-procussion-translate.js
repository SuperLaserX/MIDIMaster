// E-mu ProCussion kits <-> the shared model (core/mainlib/common.js). A kit is a rhythm set: each zone puts one stack on a range
// of keys. The key in the middle of a range plays the stack at its own pitch (heard so from the OS in the emulator), the others
// follow in semitones unless the zone is set to Nontranspose. Stacks are found by name: the kit's own eight, then the ROM's.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as P from './emu-procussion-params.js';

const FAMILY = 'emu-procussion', ZONE = { stack: 0, low: 1, high: 2, coarse: 3, fine: 4, volume: 5, pan: 6, submix: 7, assign: 8, fixed: 9 };
const EXCLUSIVE = 6; // the first of the assignments Exclusive 1-8
const get = (d, z, k) => P.word(d, P.zoneAt(z, ZONE[k])), put = (d, z, k, v) => P.setWord(d, P.zoneAt(z, ZONE[k]), v);
const middle = (low, high) => (low + high) >> 1;
// kinds of drum: the submix they belong to, how to know one by its name, and the word that finds one in ROM. Tried in order.
const KINDS = [
  [2, /hat|\b(hh|ch|oh|ph|chh|ohh|phh)\b/i, 'hat'], [7, /cym|crash|ride|china|splash|\b(cc|rc)\b/i, 'crash'], [1, /snare|snr|\bsd\b|rim|stick/i, 'snare'], [3, /tom|\b(lt|mt|ht)\b/i, 'tom'],
  [0, /kick|kik|\bbd\b|bass ?dr/i, 'kick'], [10, /clap/i, 'clap'], [10, /conga/i, 'conga'], [10, /bongo/i, 'bongo'], [10, /cowbell|agogo|\bbell/i, 'cowbell'], [11, /shak|cabasa|marac/i, 'shaker'], [11, /tamb/i, 'tamb'], [12, /block|clave|perc|timb|guiro|triang|whistle/i, 'block'],
];
const kindOf = (t) => KINDS.find(([, w]) => w.test(t)) ?? null;

/** The stack a name asks for: { n, exact } or null. */
export function findStack(d, name, more = '') {
  const t = String(name).trim().toLowerCase(), names = P.LAYOUT.stacks;
  if (!t) return null;
  for (let s = 0; s < P.STACKS; s++) if (P.stackName(d, s).toLowerCase() === t) return { n: s + 1, exact: true };
  const same = names.findIndex((x) => x.toLowerCase() === t);
  if (same >= 0) return { n: same + P.FIRST_ROM_STACK, exact: true };
  const kind = kindOf(`${name} ${more}`), pool = names.map((x, i) => [x, i]).filter(([x]) => !kind || kind[1].test(x));
  const i = nearestName(name, pool.map(([x]) => x));
  if (i >= 0) return { n: pool[i][1] + P.FIRST_ROM_STACK, exact: false };
  return kind && pool.length ? { n: pool[0][1] + P.FIRST_ROM_STACK, exact: false } : null;
}

export function toCommon(d, ctx) {
  const notes = new Map();
  for (let z = 0; z < P.ZONES; z++) {
    const g = (k) => get(d, z, k), low = g('low'), high = g('high'), pan = g('pan'), a = g('assign');
    if (!g('stack')) continue;
    for (let n = low; n <= high; n++) {
      if (notes.has(n)) continue; // (a key two zones share: the first one's)
      const name = P.stackText(d, g('stack'), ctx);
      notes.set(n, { note: n, name, sound: name, level: g('volume') / 127, ...(pan === -8 ? {} : { pan: pan / 7 }), coarse: g('coarse') + (g('fixed') ? 0 : n - middle(low, high)), fine: Math.round((g('fine') * 100) / 64), muteGroup: a >= EXCLUSIVE ? a - EXCLUSIVE + 1 : 0 });
    }
  }
  return { model: COMMON_MODEL, kind: 'rhythm', name: P.kitName(d), notes: [...notes.values()].sort((a, b) => a.note - b.note), extra: { family: FAMILY, model: 'emu-procussion', kit: toBase64(d), match: hashBytes(d.subarray(2 * P.NAME_LENGTH)) } };
}

export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.kit ? fromBase64(c.extra.kit) : null;
  if (mine?.length === P.KIT_SIZE) { r.mapped.push('the whole kit with its stacks'); return { data: Uint8Array.from(mine), report: r }; }
  const d = Uint8Array.from(base?.length === P.KIT_SIZE ? base : P.initKit());
  if (typeof c?.name === 'string' && c.name) P.setKitName(d, c.name);
  const zones = [], lost = [];
  let exact = 0, near = 0;
  for (const nt of (c?.notes || []).filter((n) => n?.note >= 0 && n.note <= 127).sort((a, b) => a.note - b.note)) {
    const name = String(nt.name || nt.sound || nt.label || nt.wave || '').replace(/^(rom|sample):/, '');
    if (!name) continue;
    const hit = findStack(d, name, nt.sound || '');
    if (!hit) { lost.push(name); continue; }
    if (hit.exact) exact++; else near++;
    const x = { stack: hit.n, low: nt.note, high: nt.note, tune: nt.coarse || 0, fine: clamp(((nt.fine || 0) * 64) / 100, -64, 63), volume: clamp((nt.level ?? 0.8) * 127, 0, 127), pan: typeof nt.pan === 'number' ? clamp(nt.pan * 7, -7, 7) : -8, mute: nt.muteGroup || 0, submix: kindOf(`${name} ${nt.sound || ''}`)?.[0] ?? 13 };
    // neighbours that play one sound become one zone: all at one pitch, or a semitone more for each key
    const p = zones.at(-1), step = p ? nt.note - p.low : 0, one = p && p.high === nt.note - 1 && ['stack', 'fine', 'volume', 'pan', 'mute'].every((k) => p[k] === x[k]);
    if (one && x.tune === p.tune && p.scale !== true) { p.high = nt.note; p.scale = false; } else if (one && x.tune === p.tune + step && p.scale !== false) { p.high = nt.note; p.scale = true; } else zones.push(x);
  }
  if (zones.length) for (let z = 0; z < P.ZONES; z++) {
    const x = zones[z]; put(d, z, 'stack', x?.stack ?? 0); if (!x) continue;
    if (x.mute > 8) r.dropped.push(`mute group ${x.mute} (a kit has eight)`);
    put(d, z, 'low', x.low); put(d, z, 'high', x.high); put(d, z, 'coarse', clamp(x.tune + (x.scale ? middle(x.low, x.high) - x.low : 0), -48, 48)); put(d, z, 'fine', x.fine); put(d, z, 'volume', x.volume); put(d, z, 'pan', x.pan);
    put(d, z, 'submix', x.submix); put(d, z, 'assign', x.mute > 0 && x.mute <= 8 ? EXCLUSIVE + x.mute - 1 : 0); put(d, z, 'fixed', x.scale === false ? 1 : 0);
  }
  if (exact) r.mapped.push(`${exact} drum(s) by name`);
  if (near) r.approximated.push(`${near} drum(s) by the nearest name or kind: listen and choose`);
  if (exact + near) r.mapped.push('keys, volume, pan, tuning and mute group of each drum');
  if (lost.length) r.dropped.push(`${lost.length} drum(s) with no stack like them`);
  if (zones.length > P.ZONES) r.dropped.push(`${zones.length - P.ZONES} drum(s) above key ${zones[P.ZONES - 1].high}: a kit has ${P.ZONES} zones`);
  return { data: d, report: tidy(r) };
}
