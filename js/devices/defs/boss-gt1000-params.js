// Boss GT-1000 and GT-1000CORE: the parameters of a patch and of the system settings, built from boss-gt1000-data.js (Roland's
// MIDI implementation). An object's data is its SysEx blocks one after the other as they travel: one byte for a value up to 127,
// wider values as nibbles, high first. docs/devices/boss-gt1000.md has the address map and the source of each fact.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, intToAddr } from '../../core/midi/roland.js';
import { programChoices } from '../generic/program-list.js';
import * as D from './boss-gt1000-data.js';
import { rowParam, rowReader } from './boss-gt-fx.js';

export const MODEL = [0, 0, 0, 0x4f], USER = 250, PRESETS = 250;
/** An address of four 7-bit bytes as a number. */
export const A = (a, b = 0, c = 0, d = 0) => a * 2 ** 21 + b * 2 ** 14 + c * 128 + d;
const range = (n) => Array.from({ length: n }, (_, i) => i), section = (key, label) => ({ key, label });
const CENTRE = 32768, NOTES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], USER_SCALE = 29;
/** The three parts of a patch: in the patch being played and in the user memories; the GT-1000's pedalboard has them too. */
const LIVE = [A(0x10), A(0x10, 1), A(0x10, 2)], MEMORY = [A(0x20), A(0x21, 0x7a), A(0x23, 0x74)], BOARD = [A(0x28), A(0x28, 1), A(0x28, 2)], STEP = A(0, 1);
/** The last part starts after the memories of the one before: 250 patches of 00 01 00 00 each. */
export const PLACES = { live: LIVE, user: (i) => MEMORY.map((a) => a + i * STEP), board: BOARD };

// ------------------------------------------------------------------ the FX types and their blocks
const KIND = { 'AC GUITAR SIM': 'AGSim', 'AC RESONANCE': 'AcReso', 'AUTO WAH': 'AWah', CHORUS: 'Chorus', 'CLASSIC-VIBE': 'CVibe', COMPRESSOR: 'Comp', DEFRETTER: 'Defretter', FEEDBACKER: 'Feedbacker', FLANGER: 'Flanger', HARMONIST: 'Harmonist', HUMANIZER: 'Humanizer', OCTAVE: 'Octave', OVERTONE: 'Overtone', PAN: 'Pan', PHASER: 'Phaser', 'PITCH SHIFTER': 'PitchShift', 'RING MOD': 'RingMod', ROTARY: 'Rotary', 'SITAR SIM': 'SitarSim', SLICER: 'Slicer', 'SLOW GEAR': 'SlowGear', 'SOUND HOLD': 'SoundHold', 'S-BEND': 'SBend', TREMOLO: 'Tremolo', 'TOUCH WAH': 'TWah', VIBRATO: 'Vibrato', DISTORTION: 'Dist', 'MASTERING FX': 'MasteringFx' };
const kindOf = (type) => KIND[type] ?? (type.endsWith(' BASS') ? `${KIND[type.slice(0, -5)]}Bass` : null);
export const FX_TYPES = D.LISTS[D.BLOCKS.PatchFx.find((r) => r[5] === 'TYPE')[6]].split('|').map((name) => [name, kindOf(name)]);
/** Bass effects whose bytes follow those of their guitar relative on the same page. */
const PAGE = { DefretterBass: 'Defretter', OctaveBass: 'Octave', SlowGearBass: 'SlowGear', TWahBass: 'TWah', MasteringFx: 'MasterFx' };

// ------------------------------------------------------------------ what applies: (label, value of a label) => shown (parameter guide)
const has = (...l) => (x) => l.includes(x);
const DELAY = { MONO: 0, PAN: 1, TAPE: 6, REVERSE: 7, SHIMMER: 8, DUAL: 9, WARP: 10, TWIST: 11, SPACE: 12, PX: 13, BIN: 14, GLITCH: 16, SDE: 17 };
const DELAY_ROWS = {
  'TAP TIME': has(DELAY.PAN), 'AUTO TRIGGER': has(DELAY.REVERSE), HEAD: has(DELAY.TAPE, DELAY.SPACE), PITCH: has(DELAY.SHIMMER), 'PITCH BAL': has(DELAY.SHIMMER), 'PITCH FEEDBACK': has(DELAY.SHIMMER), 'DUAL:MODE': has(DELAY.DUAL),
  'TWIST:MODE': has(DELAY.TWIST), 'RISE TIME': has(DELAY.TWIST), 'FALL TIME': has(DELAY.TWIST), 'FADE TIME': has(DELAY.TWIST), TRIGGER: has(DELAY.WARP, DELAY.TWIST, DELAY.GLITCH), LEVEL: has(DELAY.WARP, DELAY.TWIST), DUTY: has(DELAY.GLITCH),
  'WOW & FLUTTER': has(DELAY.SPACE, DELAY.PX, DELAY.BIN), 'DRUM ECHO:HEAD': has(DELAY.BIN), SELECTOR: has(DELAY.BIN), TONE: has(18, 19),
};
const PRIME = 4, DUAL = 3, isComp = (l, v) => (l === 'THRESHOLD' ? v('TYPE') === 5 : l !== 'SUSTAIN' || v('TYPE') !== 5);
const second = (l) => /^(HR2|PS2):/.test(l);
const SHOWN = {
  PatchComp: isComp, PatchFxComp: isComp,
  PatchMstDelay: (l, v) => {
    const t = v('TYPE');
    if (l === 'ON/OFF' || l === 'TYPE') return true;
    if (/^D[12] /.test(l)) return t === DELAY.DUAL;
    if (l === 'FALL TIME' || l === 'FADE TIME') return t === DELAY.TWIST && (v('TWIST:MODE') === 1) === (l === 'FADE TIME');
    return DELAY_ROWS[l] ? DELAY_ROWS[l](t) : t !== DELAY.TWIST;
  },
  PatchChorus: (l, v) => { const dual = v('TYPE') === DUAL; return / [12]$|^OUTPUT MODE$/.test(l) ? dual : !dual || /^(ON\/OFF|TYPE|DIRECT LEVEL)$/.test(l); },
  PatchFxChorus: (l, v) => {
    const t = v('TYPE'), ce1 = t > PRIME;
    if (l === 'TYPE' || l === 'DIRECT LEVEL') return true;
    if (/ [12]$/.test(l)) return t === DUAL;
    if (/^(OUTPUT MODE|SWEETNESS|BELL)$/.test(l)) return t === PRIME;
    if (l.startsWith('PREAMP')) return ce1;
    return t !== DUAL && (!ce1 || /^(RATE|DEPTH|EFFECT LEVEL)$/.test(l));
  },
  PatchReverb: (l, v) => {
    const t = v('TYPE');
    if (/^(PITCH|LEVEL) [12]$/.test(l)) return t === 7;
    if (/ [12]$/.test(l)) return t === 8;
    if (/^(MODE|SPREAD TIME|FEEDBACK|TRIGGER)$/.test(l)) return t === 9;
    return t !== 9 || /^(ON\/OFF|TYPE|TONE|EFFECT LEVEL|DIRECT LEVEL)$/.test(l);
  },
  PatchPedalFx: (l, v) => (/^(PITCH M|PEDAL BEND:)/.test(l) ? v('TYPE') === 0 : /^(WAH|PEDAL M)/.test(l) ? v('TYPE') === 1 : true),
  PatchEq: (l, v, at) => (at < 2 ? true : (at >= 13) === (v('TYPE') === 1)),
  PatchFxFeedbacker: (l, v) => /^(MODE|TRIGGER)$/.test(l) || (v('MODE') === 0) === (l === 'DEPTH'),
  PatchFxHarmonist: (l, v, at) => (second(l) ? v('VOICE') > 0 && (at < 15 || v('HR2:HARMONY') === USER_SCALE) : at < 15 || v('HR1:HARMONY') === USER_SCALE),
  PatchFxPitchShift: (l, v) => !second(l) || v('VOICE') > 0,
  PatchFxHumanizer: (l, v) => (l === 'SENS' ? v('MODE') === 0 : l !== 'MANUAL' || v('MODE') === 1),
  PatchFxOctave: (l, v) => (/OCT$/.test(l) ? v('TYPE') === 0 : !/^(RANGE|OCTAVE LEVEL)$/.test(l) || v('TYPE') === 1),
  PatchFxPhaser: (l, v) => /^(TYPE|RATE|DEPTH|EFFECT LEVEL|DIRECT MIX)$/.test(l) || v('TYPE') === 0,
  PatchDist: (l, v) => l !== 'SOLO LEVEL' || v('SOLO SW') === 1, PatchFxDist: (l, v) => l !== 'SOLO LEVEL' || v('SOLO SW') === 1, PatchPreamp: (l, v) => l !== 'SOLO LEVEL' || v('SOLO SW') === 1,
  PatchEfct: (l, v) => {
    const d = /^DIV(\d)(?: ([AB]))?:(.*)$/.exec(l), m = /^MIX(\d):(A\/B BALANCE|SPREAD)$/.exec(l), s = /^SEND\/RETURN (\d):(RETURN LEVEL|ADJUST)$/.exec(l);
    if (d) return d[3] === 'MODE' || (d[2] ? v(`DIV${d[1]}:MODE`) === 1 && (d[3] === 'DYNA SENS' ? v(`DIV${d[1]} ${d[2]}:DYNAMIC`) > 0 : !d[3].startsWith('CUTOFF') || v(`DIV${d[1]} ${d[2]}:FILTER`) > 0) : v(`DIV${d[1]}:MODE`) === 0);
    if (m) return v(`DIV${m[1]}:MODE`) === 1;
    return !s || v(`SEND/RETURN ${s[1]}:MODE`) < 2;
  },
};
const DECIDES = /^(TYPE|MODE|VOICE|TWIST:MODE|HR[12]:HARMONY|SOLO SW|DIV\d( [AB])?:(MODE|DYNAMIC|FILTER)|SEND\/RETURN \d:MODE)$/;

// ------------------------------------------------------------------ the chain: 49 places, the 45th is empty
const SPLITS = [35, 38, 41], RESERVED = 44, RESERVED_AT = 44, CHAIN = 104, LENGTH = 49, FX4 = 20;
/** Linked elements: the byte that links them, and what must stand together. */
const LINKS = { send: 52, main: 69, sub: 82 }, OUTS = { main: [34, 33, 47, 48], sub: [32, 31, 45, 46] }; // bypass R, bypass L, out L, out R
const spans = (c) => SPLITS.map((s) => [s, s + 1, s + 2].map((e) => c.indexOf(e)));
/** Whether the unit takes a chain (the notes of Roland's table): only a complete one with its dividers one inside a path of the other. */
export function validChain(c, links = {}) {
  if (c.length !== LENGTH || c[RESERVED_AT] !== RESERVED || new Set(c).size !== LENGTH || c.some((x) => x >= LENGTH)) return false;
  const l = spans(c);
  if (l.some(([a, b, m]) => !(a < b && b < m))) return false;
  for (const x of l) for (const y of l) if (x !== y && x[0] < y[0] && y[0] < x[2] && !(y[2] < x[1] || (y[0] > x[1] && y[2] < x[2]))) return false;
  if (links.send && c.indexOf(25) !== c.indexOf(24) + 1) return false;
  return Object.entries(OUTS).every(([k, [br, bl, ol, or]]) => { const at = c.indexOf(bl); return !links[k] || (c.indexOf(br) < at && c.indexOf(ol) === at + 1 && c.indexOf(or) === at + 2); });
}
/** The chain with its linked elements side by side again. */
function keepLinks(list, links) {
  const c = list.filter((x) => x !== RESERVED), after = (e, ...l) => { for (const x of l) c.splice(c.indexOf(x), 1); c.splice(c.indexOf(e) + 1, 0, ...l); };
  if (links.send) after(24, 25);
  for (const [k, [br, bl, ol, or]] of Object.entries(OUTS)) if (links[k]) { after(bl, ol, or); if (c.indexOf(br) > c.indexOf(bl)) { c.splice(c.indexOf(br), 1); c.splice(c.indexOf(bl), 0, br); } }
  c.splice(RESERVED_AT, 0, RESERVED);
  return c;
}
const FOLLOWS = { 25: 'send', 47: 'main', 48: 'main', 45: 'sub', 46: 'sub' };

/** The parameters, layouts and addresses of one model; core: the GT-1000CORE. */
export function gt1000Params(core) {
  const mark = core ? '**' : '*', other = core ? '*' : '**', here = (flag) => flag !== other;
  // ---------------------------------------------------------------- texts of this model
  const text = (t) => { const s = t.includes('>') && !/->|>PLAY|>DUB/.test(t) ? t.split('>') : null; return (s ? (core ? s[1] : s[0]) : t).replace(/\*+$/, ''); };
  const label = (t) => t.replace(/(\w+)>(\w+)/, core ? '$2' : '$1');
  const plain = rowReader(D), lists = new Map();
  const read = (row) => {
    const v = plain(row);
    if (!v.options) return v;
    if (!lists.has(v.options)) lists.set(v.options, v.options.filter(([, t]) => t && (!/\*$/.test(t) || /[^*]\*{2}$/.test(t) === core)).map(([x, t]) => [x, text(t)]));
    return { ...v, options: lists.get(v.options) };
  };
  const rowsOf = (block) => D.BLOCKS[block] ?? [], offsetOf = (block, l) => rowsOf(block).find((r) => r[5] === l)[0];
  /** One parameter; what only the other model has is kept and not shown. */
  const param = (row, where, extra = {}) => rowParam(read, row, where, { label: label(row[5]), ...(here(row[7]) && row[7] !== 'fixed' ? {} : { hidden: true, generator: false }), ...extra });

  // ---------------------------------------------------------------- layouts
  function lay(parts) {
    let size = 0;
    const l = parts.map(([block, name, address, bytes]) => { const p = { block, name, address, size: bytes, offset: size }; size += bytes; return p; }), names = new Map(l.map((p) => [p.name, p]));
    return { parts: l, size, at: (name) => names.get(name).offset, part: (name) => names.get(name) };
  }
  const partAt = (L, at) => L.parts.findLast((q) => q.offset <= at);
  /** A parameter's send(): the bytes of one or more places at their own addresses, in that order. */
  const sender = (L, places) => (_v, ctx, data) => {
    const msgs = places.map(([at, n]) => { const p = partAt(L, at); return dt1(MODEL, ctx.deviceId, intToAddr(p.address + at - p.offset), Array.from(data.slice(at, at + n))); });
    return msgs.length === 1 ? msgs[0] : msgs;
  };
  const patchParts = D.PATCH_PARTS.map((l) => l.filter((p) => here(p[4])));
  const PATCH = lay(patchParts.flatMap((l, i) => l.map(([b, n, at, size]) => [b, n, LIVE[i] + at, size])));
  PATCH.parts.forEach((p) => { p.third = LIVE.findLastIndex((a) => a <= p.address); });
  /** The parts of a patch at another place (PLACES.user(i), PLACES.board). */
  const partsAt = (place) => PATCH.parts.map((p) => ({ ...p, address: place[p.third] + p.address - LIVE[p.third] }));

  // ---------------------------------------------------------------- patch numbers
  const five = (i) => `${String(Math.floor(i / 5) + 1).padStart(2, '0')}-${(i % 5) + 1}`, three = (i) => String(i + 1).padStart(3, '0');
  const PATCH_NUMBERS = range(USER + PRESETS).map((n) => `${n < USER ? 'U' : 'P'}${(core ? three : five)(n % USER)}`), ALL = range(USER + PRESETS);
  const plainPatches = ALL.map((v) => [v, PATCH_NUMBERS[v]]), slot = (v) => (v < USER ? [0, v] : [1, v - USER]);
  const patchChoices = (ctx) => (ctx?.names?.patch?.size ? programChoices(ctx, { object: 'patch', values: ALL, label: (v) => PATCH_NUMBERS[v], slot }) : plainPatches);
  const patchList = { min: undefined, max: undefined, format: undefined, parse: undefined, control: 'list', generator: false, options: plainPatches, dynamic: (_d, ctx) => ({ options: patchChoices(ctx) }) };
  const BANKS = range(100).map((i) => [i, `${i < 50 ? 'U' : 'P'}${String((i % 50) + 1).padStart(2, '0')}`]);

  // ---------------------------------------------------------------- STOMPBOX: which one an effect uses, on the effect's own card
  const STOMP = new Map();
  for (const name of ['stompBox', 'stompBox2', 'stompBox3']) for (const row of rowsOf(PATCH.part(name).block)) STOMP.set(/\((.*)\)/.exec(row[5])[1], { row, at: PATCH.at(name) });
  const send = (at, n) => sender(PATCH, [[at, n]]);
  const stompFor = (what, where, extra) => { const s = STOMP.get(what); if (!s) return []; STOMP.delete(what); return [param(s.row, { ...where, at: s.at, key: 'stomp', send }, { key: `stomp_${what.toLowerCase()}`, label: 'STOMPBOX', generator: false, help: 'The STOMPBOX that this effect uses; --- is none', ...extra })]; };

  // ---------------------------------------------------------------- one effect block
  const EFCT = PATCH.at('efct'), masterKey = (d) => d[EFCT + offsetOf('PatchEfct', 'MASTER:KEY')];
  function cardOf(block, row, group) {
    const l = row[5], n = /^D([12]) /.exec(l) ?? (/^Patch(Fx)?Chorus$|^PatchReverb$/.test(block) ? / ([12])$/.exec(l) : null);
    if (block === 'PatchFxHarmonist' && row[0] >= 15) return `${group}: ${l.slice(0, 3)} USER scale`;
    if (block === 'PatchEq' && row[0] > 1) return `${group}: ${row[0] < 13 ? 'parametric' : 'graphic'}`;
    return n ? `${group}: ${n[1]}` : group;
  }
  function effect(block, { at, key, section: sect, group, used = null, stomp }) {
    const shown = SHOWN[block], rows = rowsOf(block), offsets = new Map(); for (const r of rows) if (!offsets.has(r[5])) offsets.set(r[5], r[0]);
    const list = rows.map((row) => {
      const [o] = row, l = row[5], scale = block === 'PatchFxHarmonist' && o >= 15, vary = shown || used;
      return param(row, { at, key, section: sect, group: cardOf(block, row, group), send }, {
        ...(shown && DECIDES.test(l) ? { relayout: true } : {}), ...(block === 'PatchMstDelay' && l === 'DUAL:MODE' ? { label: 'DUAL MODE' } : l === 'TWIST:MODE' ? { label: 'MODE', relayout: true } : {}),
        ...(l === 'BRIGHT' ? { help: 'Works with some amplifier types only' } : l === 'STAGE' && block === 'PatchMstDelay' ? { help: 'Roland names this setting in the MIDI document only' } : {}),
        ...(vary && row[7] !== 'fixed' ? { dynamic: (d) => {
          if ((used && !used(d)) || (shown && !shown(l, (x) => d[at + offsets.get(x)], o))) return { hidden: true };
          return scale ? { label: `${l.slice(0, 3)}:${NOTES[((o - 15) % 12 + masterKey(d)) % 12]}` } : {};
        } } : {}),
      });
    });
    return stomp ? [...list, ...stompFor(stomp, { section: sect, group }, used ? { dynamic: (d) => (used(d) ? {} : { hidden: true }) } : {})] : list;
  }
  const FXS = core ? [1, 2, 3] : [1, 2, 3, 4];
  function fxParams(n) {
    const key = `fx${n}`, base = PATCH.at(key), type = base + offsetOf('PatchFx', 'TYPE');
    return [
      ...rowsOf('PatchFx').map((row) => param(row, { at: base, key, section: key, group: `FX${n}`, send }, row[5] === 'TYPE' ? { relayout: true } : {})),
      ...FX_TYPES.flatMap(([name, kind], t) => effect(`PatchFx${kind}`, { at: PATCH.at(`${key}${PAGE[kind] ?? kind}`), key: `${key}_${kind.toLowerCase()}`, section: key, group: name, used: (d) => d[type] === t, stomp: `Fx${n}${kind}` })),
    ];
  }

  // ---------------------------------------------------------------- the chain
  const CHAIN_AT = EFCT + CHAIN, linksOf = (d) => Object.fromEntries(Object.entries(LINKS).map(([k, o]) => [k, d[EFCT + o] === 1]));
  const usable = (c, links) => validChain(c, links) ? c : [...D.CHAIN_ORDER];
  const chainOf = (d) => usable(Array.from(d.slice(CHAIN_AT, CHAIN_AT + LENGTH)), linksOf(d));
  const isShown = (e) => e !== RESERVED && !(core && e === FX4), shownOf = (c) => c.filter(isShown), ELEMENTS = range(LENGTH).filter(isShown), chainShown = (d) => shownOf(chainOf(d));
  /** The chain with an element at a place of the shown ones, or null where the unit would refuse it. */
  function moved(c, e, to, links) {
    const rest = c.filter((x) => x !== e && x !== RESERVED), next = rest.filter(isShown)[to];
    rest.splice(next === undefined ? rest.length : rest.indexOf(next), 0, e);
    const l = keepLinks(rest, links);
    return validChain(l, links) ? l : null;
  }
  const nameOfElement = (e) => D.CHAIN[e].replace(/^BRANCH SPLIT (\d)$/, 'DIVIDER $1: path B');
  const placeCache = { id: '', map: new Map() };
  /** The places an element can take: [shown index, chain]. */
  function placesFor(c, e, links) {
    const id = `${c}|${JSON.stringify(links)}`; if (placeCache.id !== id) { placeCache.id = id; placeCache.map = new Map(); }
    if (!placeCache.map.has(e)) placeCache.map.set(e, ELEMENTS.map((_, i) => i).filter((i) => { const l = moved(c, e, i, links); return l && shownOf(l).indexOf(e) === i; }));
    return placeCache.map.get(e);
  }
  const chainParams = ELEMENTS.map((e) => ({
    key: `chain_${e}`, label: nameOfElement(e), section: 'chain', group: 'Place', offset: CHAIN_AT + e, min: 0, max: ELEMENTS.length - 1, default: shownOf(D.CHAIN_ORDER).indexOf(e), control: 'list', relayout: true, generator: false,
    options: ELEMENTS.map((_, i) => [i, String(i + 1)]), get: (d) => chainShown(d).indexOf(e), set: (d, v) => { const l = moved(chainOf(d), e, v, linksOf(d)); if (l) d.set(l, CHAIN_AT); },
    dynamic: (d) => {
      const c = chainOf(d), links = linksOf(d), l = shownOf(c), now = l.indexOf(e);
      if (links[FOLLOWS[e]]) return { hidden: true };
      return { options: [...new Set([...placesFor(c, e, links), now])].sort((a, b) => a - b).map((i) => [i, i === now ? String(i + 1) : `${i + 1} (${i < now ? 'before' : 'after'} ${nameOfElement(l[i])})`]) };
    },
    send: sender(PATCH, [[CHAIN_AT, LENGTH]]),
  }));
  const linkParam = (o) => ({ relayout: true, generator: false, get: (d) => d[EFCT + o], set: (d, v) => { const c = chainOf(d); d[EFCT + o] = v; d.set(usable(keepLinks(c, linksOf(d)), linksOf(d)), CHAIN_AT); }, send: sender(PATCH, [[CHAIN_AT, LENGTH], [EFCT + o, 1]]), help: 'The right one then follows the left one in the chain' });

  // ---------------------------------------------------------------- dividers, mixers, send / return, speakers, master
  const efctPlace = (l) => {
    let m;
    if (l.startsWith('FOOT VOLUME:')) return ['pedal', 'Foot volume', l.slice(12)];
    if ((m = /^DIV(\d)(?: ([AB]))?:(.*)$/.exec(l))) return ['route', `Divider ${m[1]}${m[2] ? `: path ${m[2]}` : ''}`, m[3]];
    if ((m = /^MIX(\d):(.*)$/.exec(l))) return ['route', `Mixer ${m[1]}`, m[2]];
    if (l === 'SEND/RETURN 1/2:STEREO LINK') return ['route', 'Send / return 1', 'STEREO LINK'];
    if ((m = /^SEND\/RETURN (\d):(.*)$/.exec(l))) return ['route', `Send / return ${m[1]}`, m[2]];
    if (l === 'LOOPER:PLAY LEVEL') return ['main', 'Patch', 'LOOPER LEVEL'];
    if ((m = /^(MAIN|SUB):STEREO LINK$/.exec(l))) return ['out', `${m[1]} L speaker`, 'STEREO LINK'];
    if ((m = /^(MAIN|SUB) ([LR]):(.*)$/.exec(l))) return ['out', `${m[1]} ${m[2]} speaker`, m[3]];
    if ((m = /^MASTER:(AMP CTL.)$/.exec(l))) return ['pedal', 'Amp control', m[1]];
    if (l.startsWith('MASTER:')) return ['main', 'Patch', l.slice(7)];
    if ((m = /^CONTROL\/ASSIGN:(.*)$/.exec(l))) return ['pedal', 'Assigns', m[1]];
    if (/CH SELECT$/.test(l)) return ['out', 'Output channel', l];
    return ['main', 'Patch', l];
  };
  const linkAt = new Set(Object.values(LINKS));
  function efctParams() {
    const rows = rowsOf('PatchEfct'), off = new Map(rows.map((r) => [r[5], r[0]])), value = (d) => (x) => d[EFCT + off.get(x)];
    const list = rows.map((row) => {
      const l = row[5], [sect, group, name] = efctPlace(l);
      return param(row, { at: EFCT, key: 'efct', section: sect, group, send }, row[7] === 'fixed' ? {} : {
        label: name, ...(DECIDES.test(l) ? { relayout: true } : {}), ...(linkAt.has(row[0]) ? linkParam(row[0]) : {}), ...(l === 'ROUTING' ? { help: 'Works only with a divider as the first element of the chain' } : l === 'FX EXPANSION' ? { help: 'Turns on FX4' } : {}),
        ...(SHOWN.PatchEfct(l, () => -1) && !/^(SEND\/RETURN|MIX|DIV)/.test(l) ? {} : { dynamic: (d) => (SHOWN.PatchEfct(l, value(d)) ? {} : { hidden: true }) }),
      });
    });
    const levels = rowsOf('PatchEfct2').map((row) => { const m = /^MIX(\d) ([AB]) LEVEL$/.exec(row[5]); return param(row, { at: PATCH.at('efct2'), key: 'mix', section: 'route', group: m ? `Mixer ${m[1]}` : 'Patch', send }, m ? { label: `PATH ${m[2]} LEVEL` } : {}); });
    return [...list, ...levels, ...[1, 2, 3].flatMap((n) => stompFor(`Divider${n}`, { section: 'route', group: `Divider ${n}` }))];
  }

  // ---------------------------------------------------------------- what an assignment can change
  const ON_OFF = [0, 1, 0, 1, 0, '', D.LISTS.indexOf('OFF|ON'), ''], TARGETS = new Map();
  for (const [category, first, items] of D.TARGETS) {
    if (core && /^FX4\b/.test(category)) continue;
    items.split('|').forEach((t, i) => {
      const [name, where] = t.split('~'); if (name.endsWith(other) && !(other === '*' && name.endsWith('**'))) return;
      const [part, at] = where?.split('.') ?? [], block = part && (part === 'efct2' ? 'PatchEfct2' : blockAt(part, Number(at)));
      TARGETS.set(first + i, { category, label: name.replace(/\*+$/, ''), part, row: block ? rowsOf(block).find((r) => r[0] === Number(at)) : ON_OFF });
    });
  }
  /** The block of a byte of a part: the bass effects share the page of their relative. */
  function blockAt(part, at) {
    const p = PATCH.part(part) ?? PATCH.part(part.replace(/Bass$/, '')), bass = `${p.block}Bass`;
    return part.endsWith('Bass') && D.BLOCKS[bass]?.some((r) => r[0] === at) ? bass : p.block;
  }
  const ranges = new Map();
  /** Lowest and highest TARGET MIN / MAX: the target's own values around 32768, a signed one with its sign. */
  function targetRange(t) {
    if (!ranges.has(t)) {
      const { row } = TARGETS.get(t) ?? { row: ON_OFF }, v = read(row), f = typeof row[6] === 'string' ? D.FMTS[row[6].slice(1)] : null, move = CENTRE + (f && f[1] === 1 ? f[0] : 0);
      ranges.set(t, { min: v.min + move, max: v.max + move, options: v.options?.map(([x, n]) => [x + move, n]), format: v.options ? undefined : (x) => (v.format ? v.format(x - move) : String(x - move)), parse: v.options ? undefined : (s) => { const x = v.parse ? v.parse(s) : parseInt(s, 10); return Number.isFinite(x) ? x + move : undefined; } });
    }
    return ranges.get(t);
  }
  const CATEGORIES = (() => { const c = new Map(); for (const [t, x] of TARGETS) { if (!c.has(x.category)) c.set(x.category, []); c.get(x.category).push([t, x.label]); } return [...c]; })();
  const allTargets = [...TARGETS].map(([t, x]) => [t, `${x.category}: ${x.label}`]), CC = [...TARGETS].find(([, x]) => x.label === 'MIDI CC#')[0], PC = CC + 1;
  const SOURCES = read(rowsOf('Assign').find((r) => r[5] === 'SOURCE')).options, sourceNo = (n) => SOURCES.find(([, t]) => t === n)[0], INT = sourceNo('INT PEDAL'), WAVE = sourceNo('WAVE PEDAL');
  const ASSIGN = { SW: 'ON/OFF', TARGET: 'TARGET', WAVEFORM: 'WAVE SHAPE', 'INT PDL TRIGGER': 'START', 'INT PDL TIME': 'TIME', 'INT PDL CURVE': 'CURVE', 'ACT RANGE LO': 'ACTIVE FROM', 'ACT RANGE HI': 'ACTIVE TO', 'MIDI CC#': 'CONTROLLER', 'MIDI CC VALUE MIN': 'VALUE MIN', 'MIDI CC VALUE MAX': 'VALUE MAX', 'MIDI PC#': 'PROGRAM', 'MIDI CH': 'MIDI CHANNEL', 'MIDI BANK MSB': 'BANK MSB', 'MIDI BANK LSB': 'BANK LSB' };
  /** The unit checks an assignment only when its last byte arrives: every change sends all 44. */
  function assignParams(n) {
    const at = PATCH.at(`assign ${n}`), key = `assign${n}`, whole = sender(PATCH, [[at, 44]]);
    const Q = Object.fromEntries(rowsOf('Assign').map((row) => [row[5], param(row, { at, key, section: n < 9 ? 'assign1' : 'assign2', group: `Assign ${n}`, send: () => whole }, { ...(ASSIGN[row[5]] ? { label: ASSIGN[row[5]] } : {}) })]));
    const get = (d, f) => readParam(d, Q[f]), is = (d, t) => get(d, 'TARGET') === t, source = (d) => get(d, 'SOURCE');
    const catOf = (d) => Math.max(0, CATEGORIES.findIndex(([c]) => c === TARGETS.get(get(d, 'TARGET'))?.category));
    const setTarget = (d, t) => { writeParam(d, Q.TARGET, t); const r = targetRange(t); writeParam(d, Q['TARGET MIN'], r.min); writeParam(d, Q['TARGET MAX'], r.max); };
    const limits = (d) => { if (is(d, CC) || is(d, PC)) return { hidden: true }; const r = targetRange(get(d, 'TARGET')); return { min: r.min, max: r.max, options: r.options, format: r.format, parse: r.parse }; };
    const hide = {
      'WAVE RATE': (d) => source(d) !== WAVE, WAVEFORM: (d) => source(d) !== WAVE, 'INT PDL TRIGGER': (d) => source(d) !== INT, 'INT PDL TIME': (d) => source(d) !== INT, 'INT PDL CURVE': (d) => source(d) !== INT,
      'MIDI CH': (d) => !is(d, CC) && !is(d, PC), 'MIDI CC#': (d) => !is(d, CC), 'MIDI CC VALUE MIN': (d) => !is(d, CC), 'MIDI CC VALUE MAX': (d) => !is(d, CC), 'MIDI PC#': (d) => !is(d, PC), 'MIDI BANK MSB': (d) => !is(d, PC), 'MIDI BANK LSB': (d) => !is(d, PC) || get(d, 'MIDI BANK MSB') === 0,
    };
    // the lower limit stays below the upper one; no bank LSB without an MSB
    const keep = {
      'ACT RANGE LO': (d, v) => { writeParam(d, Q['ACT RANGE LO'], v); if (get(d, 'ACT RANGE HI') <= v) writeParam(d, Q['ACT RANGE HI'], v + 1); }, 'ACT RANGE HI': (d, v) => { writeParam(d, Q['ACT RANGE HI'], v); if (get(d, 'ACT RANGE LO') >= v) writeParam(d, Q['ACT RANGE LO'], v - 1); },
      'MIDI BANK MSB': (d, v) => { writeParam(d, Q['MIDI BANK MSB'], v); if (!v) writeParam(d, Q['MIDI BANK LSB'], 0); },
    };
    return Object.entries(Q).flatMap(([f, p]) => {
      if (p.hidden) return [p];
      if (f === 'TARGET') return [
        { ...p, key: `${key}c`, label: 'TARGET GROUP', min: undefined, max: undefined, options: CATEGORIES.map(([c], i) => [i, c]), default: undefined, get: catOf, set: (d, v) => { if (catOf(d) !== v) setTarget(d, CATEGORIES[v][1][0][0]); }, relayout: true, generator: false },
        { ...p, min: undefined, max: undefined, options: allTargets, get: (d) => get(d, 'TARGET'), set: setTarget, relayout: true, control: 'list', generator: false, dynamic: (d) => ({ options: CATEGORIES[catOf(d)][1] }) },
      ];
      if (f === 'TARGET MIN' || f === 'TARGET MAX') return [{ ...p, generator: false, dynamic: limits }];
      const lists = f === 'MIDI CC#' ? { control: 'list', options: range(128).map((i) => [i, `CC#${i}`]) } : f === 'MIDI PC#' ? { control: 'list', options: range(128).map((i) => [i, String(i + 1)]), format: undefined, parse: undefined } : {};
      return [{ ...p, ...lists, ...(['SOURCE', 'MIDI BANK MSB'].includes(f) ? { relayout: true } : {}), ...(keep[f] ? { get: (d) => get(d, f), set: keep[f], relayout: true } : {}), ...(hide[f] ? { dynamic: (d) => (hide[f](d) ? { hidden: true } : {}) } : {}) }];
    });
  }

  // ---------------------------------------------------------------- pedals, LEDs, MIDI
  const spaced = (l) => l.replace(/^BANK(DOWN|UP)$/, 'BANK $1').replace(/^CNUM$/, 'CURRENT NUMBER');
  const PEDAL_NAMES = { Exp1Sw: 'EXP1 SW', BankDown: 'BANK DOWN', BankUp: 'BANK UP', CNum: 'CURRENT NUMBER' };
  /** "Manual Num1 Mode" -> {manual, name, what} */
  const pedal = (l) => { const m = /^(Manual )?(.*?) (Function|Mode|Preference)$/.exec(label(l)); return m && { manual: !!m[1], name: PEDAL_NAMES[m[2]] ?? m[2].toUpperCase(), what: m[3] }; };
  const pedalPlace = (l) => { const c = pedal(l); return c && { group: c.what === 'Preference' ? (c.manual ? 'Manual mode set by' : 'Set by') : c.manual ? 'Manual mode' : /^EXP\d$/.test(c.name) ? 'Expression pedals' : 'Pedals', label: c.what === 'Mode' ? `${c.name} mode` : c.name }; };
  const commonParams = () => rowsOf('PatchCommon').filter((r) => r[7] !== 'text').map((row) => {
    const l = row[5], p = pedalPlace(l), at = PATCH.at('common'), midi = /^PATCH MIDI (\d):(.*)$/.exec(l), names = p ? ['pedals', p.group, p.label] : midi ? ['midi', `Message ${midi[1]}`, midi[2]] : l.startsWith('AMP CTL') ? ['pedal', 'Amp control', l] : ['main', 'Input', core ? l : l.replace(' R', '')];
    return param(row, { at, key: 'com', section: names[0], group: names[1], send }, row[7] === 'fixed' ? {} : { label: names[2] });
  });
  const STATE_AT = 22, STATES = [['NUM1', 'DOWN'], ['NUM2', 'UP'], ['NUM3'], ['NUM4'], ['NUM5'], ['CURRENT NUMBER'], ['BANK DOWN'], ['BANK UP'], ['CTL1', 'CTL1'], ['CTL2', 'CTL2'], ['CTL3', 'CTL3'], ['CTL4', 'CTL4'], ['CTL5', 'CTL5'], ['CTL6'], ['CTL7'], ['EXP1 SW']];
  function ledParams() {
    const at = PATCH.at('led');
    return [
      ...rowsOf('PatchLed').filter((r) => r[0] !== STATE_AT).map((row) => param(row, { at, key: 'led', section: 'led', group: `${/ ON$/.test(row[5]) ? 'On' : 'Off'}: colour`, send }, { label: spaced(label(row[5]).replace(/ (ON|OFF)$/, '')) })),
      ...STATES.flatMap((names, bit) => { const name = names[core ? 1 : 0], o = at + STATE_AT + 7 - (bit >> 2), m = 1 << (bit & 3); return name ? [{ key: `state_${bit}`, label: name, section: 'led', group: 'Switch state', offset: o, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', default: 0, generator: false, get: (d) => (d[o] & m ? 1 : 0), set: (d, v) => { d[o] = v ? d[o] | m : d[o] & ~m; }, send: sender(PATCH, [[at + STATE_AT, 8]]) }] : []; }),
    ];
  }
  const nameParams = (at, length, sect, first, sending, key = 'name') => range(length).map((i) => ({ key: `${key}_${i}`, label: `Name ${i + 1}`, section: sect, group: 'Name', offset: at + i, min: 32, max: 126, default: first.charCodeAt(i) || 32, hidden: true, generator: false, send: sending(at + i, 1) }));

  // ---------------------------------------------------------------- the whole patch
  const CHOICE = /^(BANK [ML]SB|PC#|CC\d#|AMP CTL BPM\d)$/;
  const asList = (p) => (p.options || p.max === undefined || p.hidden || !CHOICE.test(p.label) || p.label.startsWith('AMP') ? p : { ...p, min: undefined, max: undefined, format: undefined, parse: undefined, control: 'list', options: range(p.max - p.min + 1).map((i) => [p.min + i, p.format ? p.format(p.min + i) : String(p.min + i)]) });
  const own = (block, name, key, sect, group, stomp) => effect(block, { at: PATCH.at(name), key, section: sect, group, stomp });
  const PATCH_PARAMS = [
    ...nameParams(PATCH.at('common'), 16, 'main', 'INIT PATCH', send), ...efctParams(), ...commonParams(), ...chainParams,
    ...own('PatchComp', 'comp', 'comp', 'drive', 'COMPRESSOR', 'Comp'), ...[1, 2].flatMap((n) => own('PatchDist', `dist${n}`, `dist${n}`, 'drive', `DISTORTION ${n}`, `Dist${n}`)),
    ...[1, 2].flatMap((n) => own('PatchPreamp', `preamp${'AB'[n - 1]}`, `amp${n}`, 'amp', `AIRD PREAMP ${n}`, `Preamp${n}`)), ...[1, 2].flatMap((n) => own('PatchNs', `ns${n}`, `ns${n}`, 'amp', `NOISE SUPPRESSOR ${n}`, `Ns${n}`)),
    ...[1, 2, 3, 4].flatMap((n) => own('PatchEq', `eq${n}`, `eq${n}`, 'eq', `EQUALIZER ${n}`, `Eq${n}`)), ...[1, 2, 3, 4].flatMap((n) => own('PatchDelay', `delay${n}`, `dly${n}`, 'delay', `DELAY ${n}`, `Delay${n}`)),
    ...own('PatchMstDelay', 'mstDelay', 'mdly', 'delay', 'MASTER DELAY', 'MstDelay'), ...own('PatchChorus', 'chorus', 'cho', 'space', 'CHORUS', 'Chorus'), ...own('PatchReverb', 'reverb', 'rev', 'space', 'REVERB', 'Reverb'),
    ...FXS.flatMap(fxParams), ...own('PatchPedalFx', 'pedalFx', 'pfx', 'pedal', 'Pedal FX', 'PedalFx'),
    ...range(16).flatMap((i) => assignParams(i + 1)), ...ledParams(),
  ].map(asList);
  // the STOMPBOX of an effect the CORE does not have stays as it was read
  for (const [what, { row, at }] of STOMP) PATCH_PARAMS.push(param(row, { at, key: 'stomp', section: 'main', group: 'STOMPBOX', send }, { key: `stomp_${what.toLowerCase()}`, hidden: true, generator: false }));
  const PATCH_SECTIONS = [section('main', 'Patch'), section('chain', 'Chain'), section('drive', 'Comp / Distortion'), section('amp', 'Amps / NS'), section('eq', 'Equalizers'), section('delay', 'Delays'), section('space', 'Chorus / Reverb'), ...FXS.map((n) => section(`fx${n}`, `FX${n}`)), section('route', 'Dividers / Send'), section('out', 'Speakers'), section('pedal', 'Pedal FX / Volume'), section('pedals', 'Pedals'), section('assign1', 'Assign 1-8'), section('assign2', 'Assign 9-16'), section('midi', 'MIDI'), section('led', 'LEDs')];

  // ---------------------------------------------------------------- system
  const block = (b, name, address) => [b, name, address, Math.max(...rowsOf(b).map((r) => r[0] + r[1]))], INPUTS = 10;
  const SYSTEM = lay([
    block('SystemCommon', 'common', 0), block('SystemControl', 'control', A(0, 0, 0x10)), block('SystemMidi', 'midi', A(0, 0, 0x30)), block('SystemInOut', 'inout', A(0, 0, 0x40)), block('SystemEfct', 'efct', A(0, 0, 0x50)), block('SystemPitch', 'pitch', A(0, 0, 0x60)), block('SystemControl2', 'control2', A(0, 0, 0x70)),
    ...range(INPUTS).map((i) => block('SystemInputSetting', `input ${i + 1}`, A(0, 1, i))), ...range(4).map((i) => [null, `map ${i + 1}`, A(0, 0x10, 4 * i), 512]), block('SetupEfct', 'setup', A(0, 0x20, 1)),
  ]);
  const KNOBS = D.KNOBS.filter(([c]) => !(core && /^FX 4\b/.test(c))).flatMap(([c, first, l]) => l.split('|').map((n, i) => [first + i, `${c}: ${n}`])).filter(([, t]) => !/\*$/.test(t) || (/\*\*$/.test(t) === core)).map(([v, t]) => [v, t.replace(/\*+$/, '')]);
  const sys = (at, n) => sender(SYSTEM, [[at, n]]);
  const OUT = (l) => { let m; if ((m = /^(MAIN|SUB) ([LR]):(?!LEVEL|AIRD)(.*)$/.exec(l))) return [`${m[1]} ${m[2]} global EQ`, m[3]]; if ((m = /^(MAIN|SUB)( R)?:AIRD OUTPUT SELECT$/.exec(l))) return ['Output select', `${m[1]}${m[2] ? ' R' : ' L'}`]; if (l.startsWith('USB ')) return ['USB audio', l.slice(4)]; if (l.startsWith('TOTAL:')) return ['Total', l.slice(6)]; if ((m = /^(MAIN|SUB) ([LR]):LEVEL$/.exec(l))) return ['Global EQ level', `${m[1]} ${m[2]}`]; return /^SEND/.test(l) ? ['Jacks', l] : /^(MAIN|SUB):/.test(l) ? ['Outputs', l.replace(':', ' ')] : ['Jacks', l]; };
  function systemParams() {
    const out = [];
    for (const { name, block: b, offset: at } of SYSTEM.parts) {
      const n = / (\d+)$/.exec(name)?.[1], add = (key, where, extra = () => ({}), skip = () => false) => { for (const row of rowsOf(b)) if (!skip(row)) { const [sect, group, l] = where(row[5]); out.push(param(row, { at, key, section: sect, group, send: sys }, row[7] === 'fixed' ? {} : { ...(l ? { label: l } : {}), ...extra(row) })); } };
      if (name === 'common') {
        const knob = (l) => /^KNOB(\d) SETTING$/.exec(l)?.[1], pair = sender(SYSTEM, [[at + 7, 2]]);
        const lead = (l) => (knob(l) ? ['panel', 'Knobs on the play screen', `KNOB ${knob(l)}`] : /^TUNER|^Tuner/.test(l) ? ['panel', 'Tuner', l.toUpperCase()] : /^METRONOME/.test(l) ? ['panel', 'Metronome', l.slice(10)] : /^BANK/.test(l) ? ['panel', 'Banks', l] : /^AMP CTL|HOLD$|^CTL/.test(l) ? ['pedals', 'Jacks', l] : ['panel', 'Unit', l === 'Patch Number' ? 'PATCH' : l === 'SHOW AUTO OFF WARNING AT STARTUP' ? 'AUTO OFF WARNING' : l]);
        add('com', lead, (row) => {
          const l = row[5], no = (d) => readParam(d, { offset: at + row[0], nibbles: 4 });
          if (l === 'Patch Number') return { ...patchList, readOnly: true, help: 'Select patches on the patch page' };
          if (knob(l)) return { control: 'list', generator: false, min: undefined, max: undefined, options: KNOBS, dynamic: (d) => (KNOBS.some(([v]) => v === no(d)) ? {} : { options: [...KNOBS, [no(d), `No. ${no(d)}`]] }) };
          return l.startsWith('BANK EXTENT') ? { min: undefined, max: undefined, control: 'list', options: BANKS, send: pair } : {};
        });
      } else if (name === 'control' || name === 'control2') {
        const from = at + 21, both = sender(SYSTEM, [[from, 8]]);
        add(name === 'control' ? 'ctl' : 'ctl2', (l) => { const p = pedalPlace(l); return p ? ['pedals', p.group, p.label] : l.startsWith('PATCH EXTENT') ? ['panel', 'Banks', l] : l.startsWith('INPUT SETTING') ? ['in', 'In use', core ? l : 'INPUT SETTING'] : ['pedals', 'Mode', l.replace(' Function', '').toUpperCase()]; },
          (row) => (/^(Down & Up|Up & Ctl1)/.test(row[5]) ? { label: row[5].replace(' Function', '').toUpperCase(), group: 'Two pedals together' } : row[5].startsWith('PATCH EXTENT') ? { ...patchList, send: both } : {}));
      } else if (name === 'midi') add('midi', (l) => ['midi', / CC#$/.test(l) ? 'Controllers sent' : 'MIDI', spaced(label(l).replace(/ CC#$/, ''))], (row) => (/ CC#$/.test(row[5]) ? { control: 'list' } : {}));
      else if (name === 'inout') add('io', (l) => ['out', ...OUT(l)]);
      else if (name === 'efct') add('ge', (l) => (l.startsWith('PHRASE') ? ['panel', 'Looper', l.slice(12)] : l === 'METRONOME LEVEL' ? ['panel', 'Metronome', 'LEVEL'] : l.startsWith('TOTAL:') ? ['panel', 'Metronome', 'OUTPUT'] : ['out', 'Jacks', l.replace(':', ' ')]));
      else if (name === 'pitch') add('tun', () => ['panel', 'Tuner']);
      else if (name === 'setup') add('now', (l) => ['in', 'Now', l.replace(' R', core ? ' R' : '').replace('MAIN:DIR MON', 'USB MONITOR MAIN').replace('SUB:DIR MON', 'USB MONITOR SUB').replace('INPUT_L_SW', 'INPUT L IN USE')]);
      else if (name.startsWith('input')) { out.push(...nameParams(at, 16, 'in', '', sys, `in${n}n`)); add(`in${n}`, () => ['in', 'Input levels', `SETTING ${n}`], () => ({}), (r) => r[7] === 'text'); } else range(128).forEach((i) => out.push({ key: `map${n}_${i}`, label: `Program ${i + 1}`, section: `map${n}`, group: `Programs ${(i >> 5) * 32 + 1}-${(i >> 5) * 32 + 32}`, offset: at + 4 * i, nibbles: 4, default: ((n - 1) * 128 + i) % (USER + PRESETS), ...patchList, send: sys(at + 4 * i, 4) }));
    }
    return out;
  }
  const SYSTEM_PARAMS = systemParams();
  const SYSTEM_SECTIONS = [section('panel', 'Panel'), section('in', 'Inputs'), section('out', 'Outputs / USB'), section('pedals', 'Pedals'), section('midi', 'MIDI'), ...[1, 2, 3, 4].map((n) => section(`map${n}`, `Program map ${n}`))];

  // ---------------------------------------------------------------- first bytes
  function firsts(L) {
    const d = new Uint8Array(L.size);
    for (const p of L.parts) for (const b of [p.block, `${p.block}Bass`]) if (b === p.block || Object.keys(PAGE).some((k) => `PatchFx${k}` === b && PAGE[k] !== 'MasterFx')) for (const r of rowsOf(b)) writeParam(d, { offset: p.offset + r[0], nibbles: r[1] > 1 ? r[1] : undefined, size: 1 }, r[4]);
    return d;
  }
  const blank = () => { const d = firsts(PATCH); d.set(D.CHAIN_ORDER, CHAIN_AT); d.set([...'INIT PATCH'.padEnd(16)].map((c) => c.charCodeAt(0)), PATCH.at('common')); return d; };
  const blankSystem = () => {
    const d = firsts(SYSTEM); for (const p of SYSTEM_PARAMS) if (p.key.startsWith('map')) writeParam(d, p, p.default);
    d[SYSTEM.at('common') + 8] = 99; writeParam(d, { offset: SYSTEM.at('control2') + 25, nibbles: 4 }, USER + PRESETS - 1); return d;
  };
  const byKey = new Map(PATCH_PARAMS.map((p) => [p.key, p]));
  return {
    core, mark, D, PATCH, SYSTEM, PATCH_PARAMS, PATCH_SECTIONS, SYSTEM_PARAMS, SYSTEM_SECTIONS, PATCH_NUMBERS, FXS, TARGETS, KNOBS, STATES, INPUTS, byKey, blank, blankSystem, partsAt, chainOf, chainShown, linksOf, moved, nameOfElement, CHAIN_AT, EFCT, targetRange, sender,
    read: (d, key) => { const p = byKey.get(key); return p.get ? p.get(d) : readParam(d, p); },
    textOf: (p, v) => (p.options ? p.options.find(([x]) => x === v)?.[1] ?? String(v) : p.format ? p.format(v) : String(v)),
  };
}
