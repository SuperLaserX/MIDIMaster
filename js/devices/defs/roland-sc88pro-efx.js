// Roland SC-88Pro: its insertion effect, the 64 user effects and the 16 user patches, for roland-sc88-common.js. Types,
// parameter names and texts are the unit's own (roland-sc88pro-data.js); layouts and addresses: docs/devices/roland-sc88pro.md.
//
// An effect is 32 bytes wherever it is kept (the insertion effect 40 03 xx, a user effect 22 xx ss, a user patch 23 pp 40+xx):
//   00 type (2 bytes), 03-16 the type's parameters 1-20, 17-19 sends to reverb, chorus, delay, 1B / 1D controllers 1 and 2,
//   1C / 1E their depths, 1F EQ; 02 and 1A are not used.
// Type 40 ss is user effect ss: its parameters are copied when it is chosen, not its sends and controllers.

import { ccName } from '../../core/music.js';
import { blockChain } from './fx-blocks.js';
import { h } from '../../core/ui/dom.js';

export const FX = 32, USER = 0x4000;
const OFFON = [[0, 'Off'], [1, 'On']];
const pad2 = (n) => String(n).padStart(2, '0');
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** The blocks of the combined effects, by the first word of a parameter's name. */
const BLOCKS = { OD: 'Overdrive', DS: 'Distortion', EH: 'Enhancer', Cho: 'Chorus', FL: 'Flanger', Dly: 'Delay', Cmp: 'Compressor', CF: 'Chorus / Flanger', EQ: 'EQ', RT: 'Rotary', Wah: 'Wah', AW: 'Auto wah', PH: 'Phaser', TP: 'Tremolo / Pan', RM: 'Ring mod', PS: 'Pitch shifter', OD1: 'Overdrive 1', OD2: 'Overdrive 2' };

export function insertionEffects({ EFFECTS, EFX_TEXTS, USER_EFFECTS }) {
  const byType = new Map(EFFECTS.map((e, i) => [e.type[0] * 256 + e.type[1], { ...e, index: i, value: e.type[0] * 256 + e.type[1] }]));
  /** The user effects as last read or sent (64 x 32 bytes); before that, the starting ones. */
  const known = { effects: new Uint8Array(64 * FX), read: false };
  const fromImage = (r) => { for (let s = 0; s < 64; s++) for (let k = 0; k < FX; k++) known.effects[s * FX + k] = r[imageAt(k, s)]; };
  if (USER_EFFECTS) fromImage(USER_EFFECTS); // the SC-8850 has none
  const userEffect = (s) => known.effects.subarray(s * FX, (s + 1) * FX);
  const typeAt = (d, at) => d[at] * 256 + d[at + 1];
  /** The effect behind a type number; for a user effect, the one it is made from. */
  const effectOf = (v) => byType.get(v >> 8 === 0x40 ? typeAt(userEffect(v & 63), 0) : v) ?? byType.get(0) ?? byType.get(TYPES[0][0]);
  const TYPES = EFFECTS.map((e, i) => [e.type[0] * 256 + e.type[1], `${pad2(i)} ${e.name}`]);
  const typesNow = () => [...TYPES, ...range(0, 63).map((s) => [USER + s, `User ${pad2(s + 1)}: ${effectOf(USER + s).name}`])];

  /** How a parameter's values show: a list, a switch, or a number with the unit's own text. A pan of 0 shows as L63, like 1. */
  const SHOWN = EFX_TEXTS.map((t) => {
    if (typeof t === 'number') return { min: 0, max: t };
    const [lo, ...texts] = t[0] === 1 && t[1] === 'L63' ? [0, 'L63', ...t.slice(1)] : t, uniq = new Set(texts).size;
    if (uniq === 2 && texts.length === 2 && texts[0] === 'Off') return { options: OFFON, control: 'switch' };
    if (uniq === texts.length && uniq > 12) return { min: lo, max: lo + texts.length - 1, format: (v) => texts[v - lo] ?? String(v) };
    if (uniq > 40) return { min: lo, max: lo + texts.length - 1, format: (v) => texts[v - lo] ?? String(v) };
    return { texts, lo, options: texts.flatMap((x, i) => (texts.indexOf(x) === i ? [[lo + i, x]] : [])) };
  });
  // several numbers with one text make one entry; the one in use stays as it is
  const shownFor = (i, v, top) => {
    const s = SHOWN[i];
    if (!s.texts) return s;
    if (top !== undefined) return { options: s.options.filter(([x]) => x <= top) };
    const text = s.texts[v - s.lo];
    return { options: s.options.map(([x, l]) => (l === text ? [v, l] : [x, l])) };
  };
  const limitsOf = (e, n) => { const p = e.params.find(([k]) => k === n), t = p && EFX_TEXTS[p[2]]; return !p ? null : typeof t === 'number' ? [0, t] : [t[1] === 'L63' ? 0 : t[0], p[4] ?? t[0] + t.length - 2]; };

  const depth = (v) => `${v > 64 ? '+' : ''}${Math.trunc(((v - 64) * 100) / (v > 64 ? 63 : 64))}%`;
  const SOURCES = [[0, 'Off'], ...range(1, 0x5f).map((c) => [c, ccName(c) === `CC ${c}` ? ccName(c) : `CC ${c} ${ccName(c)}`]), [0x70, 'Channel aftertouch'], [0x71, 'Pitch bend']];

  /** What choosing a type does: its starting values, or a user effect's (its sends and controllers are not taken). */
  function typeChosen(d, at, v) {
    if (v >> 8 === 0x40) d.set(userEffect(v & 63).subarray(3, 0x17), at + 3);
    else (byType.get(v)?.start ?? []).forEach((x, i) => { d[at + 3 + i] = x; });
    d.set([40, 0, 0], at + 0x17); d[at + 0x1f] = 1; // the sends and the EQ switch go back with every type
  }
  /**
   * The parameters of an effect whose 32 bytes start at `at`. key(k), extra(k, n): what the object adds to each (k: the byte,
   * n: how many); users: may the type be a user effect?
   */
  function params({ at, key = (k) => `fx${k}`, group = 'Insertion effect', sendsGroup = 'Sends and controllers', section, users = false, extra = () => ({}) }) {
    const out = [], add = (k, label, p, n = 1) => out.push({ key: key(k), label, offset: at + k, group: k > 0x16 ? sendsGroup : group, ...(section ? { section } : {}), ...(n > 1 ? { size: n } : {}), ...p, ...extra(k, n) });
    add(0, 'Effect', {
      options: users ? [...TYPES, ...range(0, 63).map((s) => [USER + s, `User ${pad2(s + 1)}`])] : TYPES, relayout: true, after: (d, v) => typeChosen(d, at, v), ...(users ? { dynamic: () => ({ options: typesNow() }) } : {}),
      help: users ? 'Sets all its parameters to their starting values. Parts go through it with Insertion effect On (Parts page).' : 'Sets all its parameters to their starting values.',
    }, 2);
    for (let n = 1; n <= 20; n++) {
      add(2 + n, `Parameter ${n}`, {
        min: 0, max: 127,
        dynamic: (d) => {
          const p = effectOf(typeAt(d, at)).params.find(([k]) => k === n);
          return p ? { label: p[1], ...shownFor(p[2], d[at + 2 + n], p[4]), help: p[3] ? `Controller ${p[3]} moves it.` : '' } : { hidden: true };
        },
      });
    }
    ['reverb', 'chorus', 'delay'].forEach((x, i) => add(0x17 + i, `Send to ${x}`, { min: 0, max: 127, help: i === 2 ? 'Not in double module mode.' : `From the effect to the ${x}.` }));
    for (const c of [0, 1]) {
      add(0x1b + 2 * c, `Controller ${c + 1}`, { options: SOURCES, help: `What moves the parameter marked "Controller ${c + 1} moves it".` });
      add(0x1c + 2 * c, `Depth ${c + 1}`, { min: 0, max: 127, format: depth });
    }
    add(0x1f, 'EQ', { options: OFFON, control: 'switch', help: 'Does the effect\'s sound go through the EQ? Not in double module mode.' });
    for (const k of [2, 0x1a]) add(k, `Byte ${k}`, { readOnly: true, hidden: true, group: 'Not used' });
    return out;
  }

  /** The combined effects as blocks: one after the other, or two side by side. */
  function picture(at) {
    return ({ data }) => {
      const e = effectOf(typeAt(data, at)), side = e.type[0] === 0x11;
      const found = [];
      if (e.type[0] > 1) for (const [n, label] of e.params) {
        const [word] = label.split(' '), b = BLOCKS[word.replace(/^RM.*/, 'RM')];
        if (!b) continue;
        let x = found.find((y) => y.b === b);
        if (!x) found.push(x = { b, label: b });
        const v = data[at + 2 + n];
        if (/^\S+ Sw$/.test(label)) x.off = !v;
        if (/^\S+ Sel$/.test(label)) x.label = { OD: ['Overdrive', 'Distortion'], CF: ['Chorus', 'Flanger'], TP: ['Tremolo', 'Pan'] }[word.replace(/\d/, '')][v ? 1 : 0] + (/\d/.exec(word)?.[0] ? ` ${/\d/.exec(word)[0]}` : '');
      }
      if (found.length < 2) return h('div');
      const blocks = found.map((x) => ({ label: x.label, ...(x.off === undefined ? {} : { sub: x.off ? 'Off' : 'On' }) }));
      return side ? h('div', blocks.map((b) => blockChain([b], { w: 96 })), h('div.muted', 'Left and right input, side by side')) : h('div', blockChain(blocks, { w: 84 }));
    };
  }
  return { byType, effectOf, known, userEffect, fromImage, typeAt, TYPES, params, picture, limitsOf, typeChosen, EFFECTS };
}

/** Where byte k of user effect s lies in their block of the memory (2A 00 00). */
export function imageAt(k, s) { return k < 2 ? s * 2 + k : k === 2 ? 0x80 + s : 0xc0 + (k - 3) * 64 + s; }

// ---------------------------------------------------------------- user patches: a patch is 0x180 bytes
//   00-07 master, 08-17 name, 18-35 reverb, chorus, delay, 36-5F EQ and insertion effect, 60 + 90q: part q + 1 (112, 32)
export const PATCH = 0x180, PATCH_FX = 0x3a, PATCH_PART = 0x60, PATCH_PART_SIZE = 0x90;
/** Address in the memory of a module -> offset in a patch. sys / eq: offsets into the system and EQ blocks. */
export const patchOfSystem = (i) => (i < 24 ? i : i >= 0x2a && i < 0x48 ? i - 0x2a + 0x18 : -1);
export const patchOfEq = (i) => (i < 0x2a ? 0x36 + i : -1);
/** The unit's address of a patch byte written alone: common 23 pp aa, parts 24-27. */
export function patchPartAddr(q, p, mid, a) {
  const hh = 0x24 + 2 * q;
  if (mid === 0x10) return [hh, p, a];
  if (mid === 0x20) return a < 0x30 ? [hh, p, 0x50 + a] : [hh + 1, p, a - 0x30];
  return [hh + 1, p, { 0: 0x30, 1: 0x31, 0x19: 0x32, 0x20: 0x33, 0x21: 0x34, 0x22: 0x35 }[a] ?? a + 0x10];
}
