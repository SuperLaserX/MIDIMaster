// Korg P3 piano module: the settings of its MULTI setup and its messages, from the unit's own program (docs/devices/korg-p3.md).
//
// The unit has one setup of eight timbres. A message carries all of it: the number of the card it was made with, then nine values a
// timbre. The editor keeps these 73 bytes as they travel. The unit writes each value into its memory as it arrives and stops at the
// first value outside a range (its display shows E.3): every message is built from tidy data.

export const MODEL = 0x1c, TIMBRES = 8, PER = 9, SIZE = 1 + TIMBRES * PER, ANY_CARD = 0x7f, CARD_SOUND = 0x40, CARD_SOUNDS = 8;
export const KEY_LOW = 21, KEY_HIGH = 108; // A0 to C8, the 88 keys
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A key as the unit shows it: 21 is A0, 108 is C8. */
export const keyName = (v) => `${KEYS[v % 12]}${Math.floor(v / 12) - 1}`;
const NOTES = upTo(KEY_HIGH - KEY_LOW + 1).map((i) => [KEY_LOW + i, keyName(KEY_LOW + i)]);
/** The sounds as the unit's display names them: 1 and 2 built in, C1 to C8 on the card. */
export const SOUNDS = [[0, '1'], [1, '2'], ...upTo(CARD_SOUNDS).map((i) => [CARD_SOUND | i, `C${i + 1}`])];
export const soundName = (v) => SOUNDS.find(([x]) => x === v)?.[1] ?? '?';
export const isCardSound = (v) => (v & CARD_SOUND) !== 0;
export const at = (t) => 1 + PER * t;

const timbreParams = (t) => {
  const o = at(t), section = `t${t}`, group = 'Timbre';
  return [
    { key: `on${t}`, label: 'Timbre', offset: o, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'MULTI parameter 1.' },
    { key: `sound${t}`, label: 'Sound', offset: o + 1, options: SOUNDS, help: '1 and 2 are the built-in sounds. C1 to C8 are the sounds of the card. MULTI parameter 2.' },
    { key: `channel${t}`, label: 'MIDI Channel', offset: o + 2, options: upTo(16).map((v) => [v, String(v + 1)]), help: 'MULTI parameter 3.' },
    { key: `keyLow${t}`, label: 'Key Window Bottom', offset: o + 3, options: NOTES, help: 'The lowest key the timbre plays. MULTI parameter 4.' },
    { key: `keyHigh${t}`, label: 'Key Window Top', offset: o + 4, options: NOTES, help: 'The highest key the timbre plays. MULTI parameter 5.' },
    { key: `octave${t}`, label: 'Octave', offset: o + 5, min: -3, max: 3, bias: 3, help: 'MULTI parameter 6.' },
    { key: `level${t}`, label: 'Level', offset: o + 6, min: 0, max: 99, get: (d) => 99 - Math.min(99, d[o + 6]), set: (d, v) => { d[o + 6] = 99 - Math.max(0, Math.min(99, Math.round(v))); }, help: 'MULTI parameter 7.' },
    { key: `detune${t}`, label: 'Detune', offset: o + 7, min: -4, max: 4, bias: 4, help: 'Fine tuning of the timbre. MULTI parameter 8.' },
    { key: `output${t}`, label: 'Output', offset: o + 8, options: [[0, '1'], [1, '2']], help: 'The group of eight voices the timbre plays on. In use when function 9 of the P3 is 1. MULTI parameter 9.' },
  ].map((p) => ({ size: 1, group, section, ...p }));
};
export const SECTIONS = [{ key: 'common', label: 'Setup' }, ...upTo(TIMBRES).map((t) => ({ key: `t${t}`, label: `Timbre ${t + 1}` }))];
export const PARAMS = [
  { key: 'card', group: 'Setup', section: 'common', label: 'Card', offset: 0, size: 1, options: [[ANY_CARD, 'Any'], ...upTo(ANY_CARD).map((v) => [v, String(v)])],
    help: 'The number of the card the setup was made with. The P3 sets it when a timbre gets a card sound. With another card in the slot the P3 shows E.2 in MULTI mode.',
    dynamic: (d) => ({ hidden: !usesCard(d) }) },
  ...upTo(TIMBRES).flatMap(timbreParams),
];
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
export const usesCard = (d) => upTo(TIMBRES).some((t) => isCardSound(d[at(t) + 1]));

const TOP = [1, 0, 15, KEY_HIGH, KEY_HIGH, 6, 99, 8, 1];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v | 0));
/** A setup the unit takes whole: every value in its range, and no card number without a card sound (the unit would show E.2). */
export function tidy(d) {
  const e = new Uint8Array(SIZE);
  for (let t = 0; t < TIMBRES; t++) {
    const o = at(t), s = d[o + 1] ?? 0;
    for (let k = 0; k < PER; k++) e[o + k] = clamp(d[o + k] ?? 0, k === 3 || k === 4 ? KEY_LOW : 0, TOP[k]);
    e[o + 1] = isCardSound(s) ? CARD_SOUND | (s & 7) : s & 1;
  }
  e[0] = usesCard(e) ? clamp(d[0] ?? ANY_CARD, 0, ANY_CARD) : ANY_CARD;
  return e;
}
/** The setup of a unit that has lost its memory: timbres 1 and 2 on, sounds 1 and 2 in turn, all on channel 1. */
export function initSetup() {
  const d = new Uint8Array(SIZE); d[0] = ANY_CARD;
  for (let t = 0; t < TIMBRES; t++) d.set([t < 2 ? 1 : 0, t & 1, 0, KEY_LOW, KEY_HIGH, 3, 0, 4, t & 1], at(t));
  return d;
}
export const same = (a, b) => !!a && !!b && a.length >= SIZE && b.length >= SIZE && upTo(SIZE).every((i) => a[i] === b[i]);
/** What a list shows for a setup: the timbres that are on, with their channels. */
export const summary = (d) => upTo(TIMBRES).filter((t) => d[at(t)]).map((t) => `${soundName(d[at(t) + 1])}/${d[at(t) + 2] + 1}`).join(' ') || 'all off';

// ------------------------------------------------------------------ messages
const head = (ctx, fn) => [0xf0, 0x42, 0x30 | ((ctx?.channel ?? 0) & 15), MODEL, fn];
export const LENGTH = 5 + SIZE + 1; // 79 bytes
export const M = {
  /** Ask for the setup. */
  request: (ctx) => [...head(ctx, 0x19), 0xf7],
  /** The whole setup. The unit writes it into its memory. */
  dump: (ctx, d) => [...head(ctx, 0x49), ...tidy(d), 0xf7],
  identity: () => [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7],
};
export const isOurs = (b) => !!b && b.length >= 6 && b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b[b.length - 1] === 0xf7;
const inRange = (b) => {
  for (let t = 0; t < TIMBRES; t++) {
    const o = 5 + at(t), s = b[o + 1];
    for (let k = 0; k < PER; k++) { if (k === 1) continue; if (b[o + k] > TOP[k] || ((k === 3 || k === 4) && b[o + k] < KEY_LOW)) return false; }
    if (isCardSound(s) ? (s & 0x3f) > 7 : s > 6) return false;
  }
  return b[5] <= ANY_CARD;
};
/** The function of a message of ours that the unit takes whole: 19h or 49h, else null (a wrong length, or a value it stops at). */
export const fnOf = (b) => (!isOurs(b) ? null : b[4] === 0x19 && b.length === 6 ? 0x19 : b[4] === 0x49 && b.length === LENGTH && inRange(b) ? 0x49 : null);
export const isDump = (b) => fnOf(b) === 0x49;
export const setupOf = (b) => tidy(Uint8Array.from(b).slice(5, 5 + SIZE));
/** The answer to an identity request: Korg, family 1C, member 0 (the P3). */
export const isIdentity = (b) => !!b && b.length === 15 && b[1] === 0x7e && b[3] === 0x06 && b[4] === 0x02 && b[5] === 0x42 && b[6] === MODEL && b[7] === 0 && b[8] === 0 && b[9] === 0;
