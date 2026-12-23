// Korg 03R/W messages, checked against its own program (display "#13"): the X5 family's under the number 30, with records of other
// sizes, a program card and rules of its own. F0 42 3g 30 <function> ... F7.

import { makeCodec, MODE } from './korg-ai2-codec.js';

export const SIZE = { program: 172, combi: 128, multi: 221, multiFx: 29, multiParts: 192, kit: 420, kits: 840, global: 21 };
export const COUNT = 100;
export const G_COUNT = 129;
const KIT_BANK = 62; // G129, the GM drum kit, has a bank of its own
/** Bank select and program change: bank 0 (A), 1 (G), 2 and 3 (the program card's C and D). With MIDI FILTER PRG on ENA only. */
export function select(ch, bank, n) {
  const kit = bank === 1 && n >= 128;
  return [[0xb0 | ch, 0, kit ? KIT_BANK : 0], [0xb0 | ch, 32, kit ? 0 : bank], [0xc0 | ch, kit ? 0 : n]].map((m) => Uint8Array.from(m));
}
/** The bank and place that both bank bytes and a program number open; without a card in, C and D open bank A. */
export function picked(high, low, pc, card) {
  if (high === KIT_BANK) return [1, 128];
  if (high === 56 || low === 1) return [1, pc];
  return [card && (low === 2 || low === 3) ? low : 0, pc % COUNT];
}
/** A mode answer (42) says which banks a card has: the high half is 0 without a formatted card, bit 1 is set for a second bank. */
export const hasBank = (m, bank) => !!((m?.body[2] ?? 0) & 0xf0) && (bank === 2 || !!(m.body[2] & 2));

/** The number of the drum sound "Orch Hit", which whole kits give and take back as the first sound of a PCM card. */
export const ORCH_HIT = 114;
/** Whole kits (52) turn Orch Hit into the first sound of a PCM card: each drum that plays it is set again by a change. */
function afterKits(ch, kits) {
  const out = [];
  for (let i = 0; i < 120; i++) if (kits[7 * i] === ORCH_HIT) out.push(X.M.kitParam(ch, i, 8, i % 60), X.M.kitParam(ch, i, 1, ORCH_HIT));
  return out.length ? [X.M.setMode(ch, MODE.global), ...out] : out;
}
export const X = makeCodec({ family: 0x30, SIZE, G_COUNT, select, picked, hasBank, afterKits, modal: true, cards: true, drumFirst: 8, steps: true, modeTwice: true });
