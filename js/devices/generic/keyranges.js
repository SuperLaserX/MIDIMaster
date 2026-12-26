// The key range of a zone, a part or a split: two settings of a card, the lowest and the highest key. The editor page
// shows them as one row (views/editor.js): two lists of notes (a long list opens with a search line, so a note can be
// typed) and a button that takes the next two keys you play. The values stored and sent are those of the settings.
//
// Two settings are a range when they have the same card and tab, their names differ only in the word for low and high
// (Lowest / Highest, Lower / Upper, Low / High, Lo / Hi, Bottom or Btm / Top) and their values read as notes. A setting
// between them for the key in the middle (Low Key, Mid Key, High Key: the points of a key track) makes them no range.
// A definition that asks for a knob, a fader or a drawbar (control) keeps it.
//
// Also here: the lowest and the highest velocity as one row of two typed numbers (isVelocity), a button that takes one
// played key for a split point, a root key or the note of a pad (onePlayedKey), and the zones of an object for the
// picture over a keyboard (zonesOf, core/ui/zones.js; obj.zones: false leaves the picture out).
// A page that shows one layer at a time names its zones itself: obj.zones = { low, high (keys of the settings), vel: [low, high],
//   show (the setting that chooses the layer shown), count(data) (how many, from 0; or a list of their numbers), name(n),
//   at(n, fn) (runs fn with layer n shown) }.

import { paramRange, formatParam } from '../../core/model/memmap.js';
import { parseNoteName } from '../../core/music.js';
import { h, toast } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';

const LOW = /(^|[^a-z])(lowest|lower|low|lo|bottom|btm|min|minimum)(?![a-z])/i, HIGH = /(^|[^a-z])(highest|higher|upper|high|hi|top|max|maximum)(?![a-z])/i;
const MID = /(^|[^a-z])(mid|middle|cent(er|re))(?![a-z])/i;
const NOTE = /^[A-G][#b♯♭]? ?-?\d$/;
const words = (label) => String(label).replace(/(low|high|lo|hi)(?=key|note|vel)/ig, '$1 ').replace(/(key|note)(?=low|high|lo|hi)/ig, '$1 ');
const bare = (label, re) => words(label).replace(re, '$1#').toLowerCase();
const OWN = ['knob', 'fader', 'drawbar'];

const known = new WeakMap(); // the parameters of an object -> its ranges by name
/** Map: the key of a setting -> {low, high} (the two settings), by the names only. */
export function keyRanges(params) {
  if (!params) return new Map();
  if (known.has(params)) return known.get(params);
  const out = new Map(), cards = new Map();
  for (const p of params) {
    if (p.hidden || p.readOnly || OWN.includes(p.control) || p.keyRange === false || /split point/i.test(p.label)) continue; // (two split points are not the ends of one range)
    const k = `${p.section ?? ''}\n${p.group ?? ''}`;
    if (!cards.has(k)) cards.set(k, []);
    cards.get(k).push(p);
  }
  for (const card of cards.values()) {
    const highs = new Map(); // what is left of the name -> its place in the card
    card.forEach((p, i) => { if (HIGH.test(words(p.label))) { const b = bare(p.label, HIGH); if (!highs.has(b)) highs.set(b, i); } });
    if (!highs.size) continue;
    card.forEach((low, i) => {
      if (!LOW.test(words(low.label))) return;
      const j = highs.get(bare(low.label, LOW)), high = card[j];
      if (!high || high === low || out.has(high.key) || out.has(low.key)) return;
      if (card.slice(Math.min(i, j) + 1, Math.max(i, j)).some((p) => MID.test(p.label))) return;
      const range = { low, high };
      out.set(low.key, range);
      out.set(high.key, range);
    });
  }
  known.set(params, out);
  return out;
}

// a value as text: the note alone where the unit's text has the number too ("13 (C#0)")
const textOf = (p, v) => { try { return String(formatParam(p, v)).trim().replace(/^\d+ \(([A-G][#b♯♭]? ?-?\d)\)$/, '$1'); } catch { return ''; } };
const noteOf = (text) => (NOTE.test(text) ? parseNoteName(text.replace(' ', '').replace('♯', '#').replace('♭', 'b')) : null);
/** True when the values of a setting (as it is now) read as notes; its ends may be words ("Off"). */
export function readsNotes(p) {
  if (p.hidden || p.readOnly || OWN.includes(p.control)) return false;
  const { min, max } = paramRange(p);
  return max - min >= 11 && [min + 1, Math.round((min + max) / 2), max - 1].every((v) => noteOf(textOf(p, v)) !== null);
}
/** What a setting stores above the MIDI note: 0 where the value is the note number. */
function ownZero(p) {
  const { min, max } = paramRange(p), mid = Math.round((min + max) / 2), says = noteOf(textOf(p, mid));
  // the value is the note number, and the unit may call note 60 C3, C4 or C5; else the value counts from the unit's own lowest key
  return says !== null && ((says - mid) % 12 !== 0 || Math.abs(says - mid) > 12) ? mid - says : 0;
}
/** The MIDI note of a value. */
export const noteForValue = (p, v) => v - ownZero(p);
/** The value of a setting for MIDI note n (its nearest key when it does not reach that far). */
export function valueForNote(p, n) {
  const { min, max } = paramRange(p), own = ownZero(p);
  let v = Math.max(min, Math.min(max, n + own));
  while (v < max && noteOf(textOf(p, v)) === null) v++; // (a word at the lower end: "Off")
  while (v > min && noteOf(textOf(p, v)) === null) v--;
  return v;
}

/** The value for a key typed as text: as the unit writes it ("C3", "c 3", "Db3" for C#3), or null. */
export function valueForText(p, text) {
  const plain = (t) => String(t).toLowerCase().replace(/\s/g, '').replace('♯', '#').replace('♭', 'b'), flat = { db: 'c#', eb: 'd#', gb: 'f#', ab: 'g#', bb: 'a#' };
  const same = (t) => plain(t).replace(/^(db|eb|gb|ab|bb)/, (x) => flat[x]), want = same(text), { min, max } = paramRange(p);
  if (want) for (let v = min; v <= max; v++) if (same(textOf(p, v)) === want) return v;
  return null;
}

const LEVELS = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];
const isLevels = (p) => p.options?.length === 8 && !p.hidden && p.options.every(([, t]) => LEVELS.includes(String(t).trim()));
/** Where a velocity stands, from soft to loud: the number itself, or 0 to 7 for a list of ppp to fff (its values may run the other way). */
export const velocityOf = (p, v) => (isLevels(p) ? LEVELS.indexOf(textOf(p, v)) : v);
export const valueForVelocity = (p, n) => (isLevels(p) ? p.options.find(([, t]) => LEVELS.indexOf(String(t).trim()) === Math.max(0, Math.min(7, n)))[0] : n);
/** The value for a velocity typed as text (a number, or mf), or null. */
export function velocityForText(p, text) {
  const t = String(text).trim().toLowerCase(), { min, max } = paramRange(p);
  if (isLevels(p)) return LEVELS.includes(t) ? valueForVelocity(p, LEVELS.indexOf(t)) : null;
  return /^\d+$/.test(t) && Number(t) >= min && Number(t) <= max ? Number(t) : null;
}
/** The marks under the picture by velocity: [[place, text]]. */
export const velocityMarks = (p) => (isLevels(p) ? LEVELS.map((t, i) => [i, t]) : [1, 32, 64, 96, 127].map((n) => [n, String(n)]));

/** True when the two settings of a range are a lowest and a highest velocity: numbers of 0 (or 1) to 127, or lists of ppp to fff. */
export function isVelocity(low, high) {
  const said = `${low.group ?? ''} ${low.label}`;
  if (!/velo|(^|[^a-z])vel([^a-z]|$)/i.test(said.replace(/([a-z])(?=[A-Z])/g, '$1 ')) || /fade|slope|curve|sens|depth|offset|level|mode|width|scan/i.test(low.label)) return false;
  return [low, high].every(isLevels) || [low, high].every((p) => { const { min, max } = paramRange(p); return !p.options && !p.hidden && !OWN.includes(p.control) && min >= 0 && min <= 2 && max >= 126 && max <= 127 && textOf(p, min).replace(/^0+(?=\d)/, '') === String(min) && textOf(p, max) === String(max); });
}

const ONE = /split|root|original|cent(er|re)|fixed note|(^|[^a-z])(key|note)( (number|no\.?))?$|note \d+$/i, NOT_ONE = /break|pitch|tun(e|ing)|freq|transpose|step|preview|velo|fade|kbd|keyboard ?track|by keyboard|key ?track|follow|octave|(^|[^a-z])(low|high|mid) key|(^| )[a-g][#b]?-?\d* note/i;
/** True for a setting that is one key and may be taken from a played key: a split point, a root key, the note of a pad. */
export const isOneKey = (p) => p.keyRange !== false && !OWN.includes(p.control) && ONE.test(p.label) && !NOT_ONE.test(`${p.group ?? ''} ${p.label}`);

// ------------------------------------------------------------ the zones of an object
const NO_ZONE = /arp|(^|[^a-z])bus([^a-z]|$)|controllers|scan|hold|kbd|filter|(^|[^a-z])amp([^a-z]|$)|modulation|keyboard ?track|key ?track|sequence|trigger|from midi|v-?link|orchestra|preview|(^|[^a-z])test/i;
const KIND = new Set('key keys note notes range ranges zone zones and velocity vel keyboard common play part parts tone tones mix pitch midi level pan tuning tune basic receive control limit limits settings performance playing layer layers window wave'.split(' '));
const zones = new WeakMap(); // the parameters of an object -> its zones
/**
 * The zones of an object: [{id, name, low, high (settings), section, group}], [] when it has fewer than two (or more
 * than 64: the keys of a memory; of those that hide what is not used, the page counts the shown ones). A zone is a key range of a part, a layer or a zone; the ranges of an arpeggio, a key
 * track or an effect are none. The name is what tells the zones apart: the card, the tab or the setting's own words.
 */
export function zonesOf(obj) {
  if (!obj?.params || obj.zones === false || obj.zones?.count) return [];
  if (zones.has(obj.params)) return zones.get(obj.params);
  let first = null; // (a setting that changes its looks is asked with the values of a new object; the page asks again with its own)
  const seen = (p) => { try { return { ...p, ...p.dynamic(first ??= obj.init(), { deviceId: 0, channel: 0 }), hidden: false }; } catch { return p; } };
  const found = [], notes = (p) => readsNotes(p.dynamic ? seen(p) : p);
  for (const [key, r] of keyRanges(obj.params)) if (key === r.low.key && !NO_ZONE.test(`${r.low.group ?? ''} ${r.low.label}`) && notes(r.low) && notes(r.high)) found.push(r);
  const section = (r) => String(obj.sections?.find((s) => s.key === r.low.section)?.label ?? ''), group = (r) => String(r.low.group ?? '');
  const own = (r) => words(r.low.label).replace(LOW, '$1').replace(/keyboard|(^|[^a-z])(key|note|range|zone|limit|window)(?![a-z])/ig, '$1').replace(/\s+/g, ' ').trim();
  // the words that say which zone it is: the tab and the card, each without the ones that say only what kind of settings they hold ("Keys", "Pitch and range")
  const plain = (t) => !t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).some((w) => !KIND.has(w));
  const said = (r) => { const s = plain(section(r)) ? '' : section(r), c = plain(group(r)) ? '' : group(r); return !s || c.startsWith(s) ? c : !c || s.endsWith(c) ? s : `${s} ${c}`; };
  const ways = [group, section, said, own, (r) => `${section(r)} ${group(r)}`.trim(), (r) => `${section(r)} ${own(r)}`.trim(), (r) => `${group(r)} ${own(r)}`.trim()];
  const way = ways.find((f) => found.every((r) => f(r)) && new Set(found.map(f)).size === found.length) || ((r) => `Zone ${found.indexOf(r) + 1}`);
  // the velocity range of the same zone: the only one of its card, or of its tab, or the one with the same own words
  const vels = [...new Set(keyRanges(obj.params).values())].filter((r) => { try { return isVelocity(seen(r.low), seen(r.high)); } catch { return false; } }), taken = new Set();
  const plainOwn = (r) => own(r).replace(/velocity|(^|[^a-z])(velo|vel)(?![a-z])/ig, '$1').replace(/\s+/g, ' ').trim().toLowerCase();
  const velOf = (r) => {
    const tab = vels.filter((x) => x.low.section === r.low.section && (r.low.section !== undefined || x.low.group === r.low.group)), card = tab.filter((x) => x.low.group === r.low.group), from = card.length ? card : tab;
    const alone = found.filter((x) => x.low.section === r.low.section && (!card.length || x.low.group === r.low.group)).length === 1;
    const x = from.length === 1 && alone ? from[0] : from.filter((y) => plainOwn(y) === plainOwn(r) && (card.length || plainOwn(r))).length === 1 ? from.find((y) => plainOwn(y) === plainOwn(r)) : null;
    if (!x || taken.has(x)) return null;
    taken.add(x);
    return x;
  };
  const out = found.length < 2 || found.length > (found.every((r) => r.low.dynamic) ? 512 : 64) ? [] : found.map((r) => { const v = velOf(r); return { id: r.low.key, name: way(r), low: r.low, high: r.high, ...(v ? { vel: v } : {}), section: r.low.section, group: r.low.group }; });
  zones.set(obj.params, out);
  return out;
}

/** The notes that are played: on the audition keyboard, on a MIDI input, on the unit. fn(note) -> off() */
export function listenNotes(g, fn) {
  const offs = [], shell = g.host?.shell;
  const pass = (b) => { if (b?.length >= 3 && (b[0] & 0xf0) === 0x90 && b[2]) fn(b[1]); };
  if (shell?.on) offs.push(shell.on('audition', pass));
  if (shell?.inputs?.on) offs.push(shell.inputs.on('activity', (_slot, b) => pass(b)));
  if (g.transport?.on) offs.push(g.transport.on('midi', (b) => pass(b)));
  return () => { for (const off of offs) off?.(); };
}

let waits = null; // stop() of the button that waits for a key
/**
 * The button of a range: the next key played is the lowest one, the key after it the highest (the other way round when
 * the second is lower). opts: { g, name (the card), fields: [low, high] (elements), set('low' | 'high', note),
 * said() -> the range in the unit's own note names, one: true for a setting that is one key (fields: [it], set('low', note)) }.
 * The element has stop() -> what it waited for ({first}: the key it has, or null), null when it did not wait; and
 * resume(first): the page was drawn again between the two keys.
 */
export function rangeButton({ g, name, fields, set, said, one = false }) {
  let off = null, first = null;
  const title = one ? 'Set it with a key: play the key' : 'Set the range with two keys: play the lowest key, then the highest key';
  const btn = h('button.icon-btn.range-keys', { type: 'button', title, 'aria-label': `${name}: ${title}`, 'aria-pressed': 'false', onclick: () => (off ? stop() : start()) }, icon('keyboard'));
  const el = h('div.pfield.range-cell.w1', btn);
  const mark = () => fields().forEach((f, i) => f?.classList.toggle('wanted', !!off && i === (first === null ? 0 : 1)));
  const esc = (ev) => { if (ev.key === 'Escape' && off) { ev.preventDefault(); stop(); } };
  function start(had = null, again = false) {
    if (waits && waits !== stop) waits(); // (one button at a time)
    waits = stop;
    first = had;
    off = listenNotes(g, played);
    btn.setAttribute('aria-pressed', 'true');
    document.addEventListener?.('keydown', esc);
    mark();
    if (!again) toast(one ? 'Play the key. Esc ends it.' : 'Play the lowest key, then the highest key. Esc ends it.', 'info', 4000);
  }
  function stop() {
    if (!off) return null;
    if (waits === stop) waits = null;
    off();
    off = null;
    btn.setAttribute('aria-pressed', 'false');
    document.removeEventListener?.('keydown', esc);
    mark();
    return { first };
  }
  function played(n) {
    if (one) { stop(); set('low', n); toast(`${name}: ${said()}.`, 'good', 2500); return; }
    if (first === null) { first = n; set('low', n); mark(); return; }
    const low = Math.min(first, n), high = Math.max(first, n);
    stop();
    if (low !== first) set('low', low);
    set('high', high);
    toast(`${name}: ${said()}.`, 'good', 2500);
  }
  el.stop = stop;
  el.resume = (had) => start(had, true);
  return el;
}
