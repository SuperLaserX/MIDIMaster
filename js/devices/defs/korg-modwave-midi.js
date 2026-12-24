// Korg modwave (original, mkII, module: one family, 65 01): what the editor does over MIDI. The definition
// (korg-modwave.js) imports this; the Performance, the library and the settings travel over the USB link
// (korg-modwave-link.js), never over MIDI.
//
// Sources: the static study of the OS 2.2.1 receivers (re/korg/modwave/midi/receivers.md; Ghidra project
// re/korg/modwave/ghidra, function names below), the owner's manual (re/korg/modwave/manual/om.txt, its MIDI
// implementation chart) and the unit's own object tree and texts read over the USB link (re/korg/modwave/live71/tree:
// "Kaoss Physics CC Assignment", "Midi CC Assign", "Macro Modifiers", Master Tune / Transpose texts). Every label is
// the unit's or the manual's. Each was settled by the study or the live checks on a modwave (OS 2.2.1, USB;
// re/korg/modwave/midi/live, tools/korg/modwave_live.mjs; the owner's button steps of 2026-12-21, midi/live/buttons).
//
// What MIDI carries (USB MIDI and DIN alike: every input port feeds one receiver, FUN_00684340), all of it on the
// modwave's Global Channel:
//   CC 24-27 (UTILITY > MIDI CC Assign)  Performance Mod Knobs 1-4, moved as their panel knobs (edits the Performance)
//   CC 9 (MIDI CC Assign)                Scale Select: 0-63 scale 1, 64-127 scale 2 (FUN_004ecb90): the Performance's
//                                        Scale (Use Global Scale Off; On: the global Scale, System Preferences, live)
//   Kaoss Physics CCs                    per UTILITY "Kaoss Physics CC Assignment" (KAOSS): X / Y / touch, their LSBs,
//                                        the throw's velocity (FUN_0072f8d0); "18-19 + SysEx": CC 18 / 19 and, for a
//                                        throw, F0 42 3g 64 00 xL xM yL yM vxL vxM vyL vyM F7 (manual p.47)
//   Program change 0-63                  slot A1-D16 of the current Set List (FUN_00d2e3a0; bank select is swallowed;
//                                        the slot in use: nothing)
//   universal SysEx                      identity; master volume (not stored); master fine / coarse tuning (the stored
//                                        Master Tune and Transpose, FUN_0068a5f0)
//   MIDI-CI (device 7F)                  Discovery, Property Exchange Get and Subscription (FUN_006accb0): DeviceInfo,
//                                        ChannelList (Global Channel, current Performance), ProgramList (the set list's
//                                        names), X-ParameterList (the 4 Mod Knobs: name, CC), X-ProgramEdit (their
//                                        values and texts). PE Set is refused: nothing is written over MIDI-CI.
// Never sent: F0 42 22 ... (the factory test page's SysEx, FactoryTestScreenPage).
//
// Exports the definition wires:
//   modwaveMidi({key = 'midi'})          {object, connectTask, follow, fetchPanel, scanBank, rescanNames, params, state}
//     .object                            the MIDI page: Mod Knobs, Kaoss Physics pad, Set List slot, Scale Select, MIDI
//                                        CC Assign; read through MIDI-CI (autoLoad), set-list slots with names (slots)
//     .connectTask                       def.connectTasks entry: follows the unit (MIDI-CI subscriptions and the CCs /
//                                        program changes the modwave sends) while the editor is open
//   globalObject() / GLOBAL_PARAMS       Master Volume, Master Tune, Transpose (universal SysEx; the unit is not read)
//   IDENTITY, MODELS, parseIdentity, describeIdentity, identityRequest, isOwn, isRequest   def.identity and friends
//   link, LINK_NEEDS, PORTS, describe, simulate   def.link / linkNeeds / ports / describe / simulate
//   programChange, slotLabel, SET_LIST_BANKS, KAOSS and the kaoss* message builders, ciSession / peGet / endSession
//   PROBES, NOT_PROBED, PROBES_FOUND     the unused-command candidates for the row 71 probe script, what the unit did

import { h } from '../../core/ui/dom.js';
import { programList } from '../generic/program-list.js';
import {
  CI_VERSION, muidBytes, muidOf, newMuid, maxSysexFor, discovery, parseDiscoveryReply, peCapabilities, peGetMessage,
  parsePeReply, parseSubscription, subscribeMessage, subscriptionOk, invalidateMuid, assemble,
} from './korg-opsix-ci.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const enc = new TextEncoder();
const dec = new TextDecoder();
const u14 = (n) => [n & 0x7f, (n >> 7) & 0x7f];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ identity
// Reply F0 7E <gch> 06 02 42 65 01 <mm> 00 <v1 v2 v3 v4> F7 (15 bytes), to F0 7E <7F or gch> 06 01 F7 (exactly 6
// bytes; FUN_00683bd0). Family 0xE5 (FUN_0049b830); model FUN_0049b840; version 2.2.1 = 02 02 01 00.
export const FAMILY = Object.freeze([0x65, 0x01]);
export const MODELS = Object.freeze([
  { key: 'original', code: [0x01, 0x00], label: 'modwave' },
  { key: 'mk2', code: [0x1d, 0x00], label: 'modwave mkII' },
  { key: 'module', code: [0x14, 0x00], label: 'modwave module' },
]);
/** def.identity: compared with an identity reply's family code (generic identify.js). */
export const IDENTITY = Object.freeze({ family: FAMILY });
export const identityRequest = (dev = 0x7f) => [0xf0, 0x7e, dev & 0x7f, 0x06, 0x01, 0xf7];

const hex2 = (b) => b.toString(16).padStart(2, '0').toUpperCase();
/** {channel (0-based Global Channel), model ('original' | 'mk2' | 'module' | null), label, version [4], os} or null. */
export function parseIdentity(raw) {
  if (!raw || raw.length < 15 || raw[0] !== 0xf0 || raw[1] !== 0x7e || raw[3] !== 0x06 || raw[4] !== 0x02 || raw[5] !== 0x42) return null;
  if (raw[6] !== FAMILY[0] || raw[7] !== FAMILY[1]) return null;
  const m = MODELS.find((x) => x.code[0] === raw[8] && x.code[1] === raw[9]) || null;
  const version = [raw[10], raw[11], raw[12], raw[13]];
  return { channel: raw[2], model: m?.key ?? null, label: m?.label ?? `modwave (model ${hex2(raw[8])} ${hex2(raw[9])})`, version, os: version.slice(0, 3).join('.') };
}
/** def.describeIdentity: "modwave mkII (OS 2.2.1)". */
export const describeIdentity = (raw) => { const i = parseIdentity(raw); return i ? `${i.label} (OS ${i.os})` : null; };

// ------------------------------------------------------------------ channel messages
/** The Mod Knob and Scale Select CCs as the modwave ships (UTILITY > MIDI CC Assign; the user's unit: the same). */
export const DEFAULT_CC = Object.freeze({ modKnobs: Object.freeze([24, 25, 26, 27]), scaleSelect: 9 });
/** Program change 0-63: slot A1-D16 of the current Set List, on the Global Channel. No bank select: the modwave takes
 *  CC 0 / 32 and ignores them (FUN_00d2e300); PC 64-127 and other channels are ignored. */
export const programChange = (ch, slot) => [[0xc0 | (ch & 15), slot & 0x3f]];
/** A slot as the modwave names it: banks A-D of 16 (manual p.5, "Set List Slot A1"). */
export const slotLabel = (n) => `${'ABCD'[(n >> 4) & 3]}${(n & 15) + 1}`;
export const SET_LIST_BANKS = Object.freeze([[0, 'A'], [1, 'B'], [2, 'C'], [3, 'D']]);

/** A received 7-bit controller as the modwave reads it (Mod Knobs, Kaoss CC 18 / 19 with "18-19 + SysEx"): 0..1,
 *  64 = 0.5 (FUN_004ecb90, FUN_0072f8d0). */
export const posOf7 = (v) => (v <= 64 ? v / 128 : (v - 127) / 126 + 1);
/** The controller value for a position 0..1, as the modwave sends one (FUN_004fc8a0). */
export const cc7Of = (p) => clamp(Math.trunc(p <= 0.5 ? p * 128 : (p - 1) * 126 + 127), 0, 127);
/** A 14-bit Kaoss position as the modwave reads it: 0..1, 0x2000 = 0.5 (FUN_0072f8d0). */
export const posOf14 = (u) => (u <= 0x2000 ? u / 16384 : (u - 16383) / 16382 + 1);
/** The 14-bit value for a position 0..1, as the modwave sends one (FUN_004fc8a0). */
export const u14Of = (p) => clamp(Math.trunc(p <= 0.5 ? p * 16384 : (p - 1) * 16382 + 16383), 0, 0x3fff);

// ------------------------------------------------------------------ Kaoss Physics over MIDI
// UTILITY "Kaoss Physics CC Assignment" (System Preferences; the unit's values 1-5 and texts, descriptor "Kaoss
// Physics MIDI Protocol"). The CCs in the order X MSB, Y MSB, touch, X LSB, Y LSB, velocity X MSB, X LSB, velocity
// Y MSB, Y LSB (FUN_0072f8d0 receives, FUN_004fc8a0 sends). Receiving X or Y MSB clears that LSB and the velocities;
// positions apply while the touch CC is held (>= 64); touch < 64 lets the ball go with the velocity received.
export const KAOSS = Object.freeze([
  { value: 1, text: '18-20, 105-110', cc: [18, 19, 20, 105, 106, 107, 108, 109, 110] },
  { value: 2, text: '18-20, 114-119', cc: [18, 19, 20, 114, 115, 116, 117, 118, 119] },
  { value: 3, text: '102-110', cc: [102, 103, 104, 105, 106, 107, 108, 109, 110] },
  { value: 4, text: '111-119', cc: [111, 112, 113, 114, 115, 116, 117, 118, 119] },
  // CC 18 / 19 as 7-bit positions (they hold the ball), a throw as SysEx (taken only with this setting, FUN_004ae7b0)
  { value: 5, text: '18-19 + SysEx', cc: [18, 19], sysex: true },
]);
export const KAOSS_DEFAULT = 1;
const kaossOf = (value) => KAOSS.find((k) => k.value === value) || KAOSS[0];
const ccMsg = (ch, cc, v) => [0xb0 | (ch & 15), cc & 0x7f, v & 0x7f];
const msbLsb = (ch, msb, lsb, u) => [ccMsg(ch, msb, (u >> 7) & 0x7f), ccMsg(ch, lsb, u & 0x7f)];

/** The Kaoss SysEx (a throw): F0 42 3g 64 00 xL xM yL yM vxL vxM vyL vyM F7; x, y 0..16383 ((0, 0) the lower left
 *  corner), vx, vy -8192..8191 sent with 8192 added ("0 is 00 40", manual p.47; FUN_004fc8a0). */
export function kaossSysex(gch, x, y, vx = 0, vy = 0) {
  const p = (v) => u14(clamp(v | 0, 0, 0x3fff));
  return [0xf0, 0x42, 0x30 | (gch & 15), 0x64, 0x00, ...p(x), ...p(y), ...p((vx | 0) + 0x2000), ...p((vy | 0) + 0x2000), 0xf7];
}
/** {channel, x, y, vx, vy} of a Kaoss SysEx, or null. */
export function parseKaossSysex(raw) {
  if (!raw || raw.length !== 14 || raw[0] !== 0xf0 || raw[1] !== 0x42 || (raw[2] & 0xf0) !== 0x30 || raw[3] !== 0x64 || raw[4] !== 0x00 || raw[13] !== 0xf7) return null;
  const g = (i) => raw[i] | (raw[i + 1] << 7);
  return { channel: raw[2] & 15, x: g(5), y: g(7), vx: g(9) - 0x2000, vy: g(11) - 0x2000 };
}
/** Finger down at (x, y) (14-bit): the positions, then touch on (or CC 18 / 19 with "18-19 + SysEx"). */
export function kaossDown(assign, ch, x, y) {
  const k = kaossOf(assign);
  if (k.sysex) return [ccMsg(ch, 18, cc7Of(posOf14(x))), ccMsg(ch, 19, cc7Of(posOf14(y)))];
  return [...msbLsb(ch, k.cc[0], k.cc[3], x), ...msbLsb(ch, k.cc[1], k.cc[4], y), ccMsg(ch, k.cc[2], 127)];
}
/** The finger moves (touch held): one axis ('x' | 'y') or both. */
export function kaossMove(assign, ch, x, y, axis = 'xy') {
  const k = kaossOf(assign);
  const out = [];
  if (axis.includes('x')) out.push(...(k.sysex ? [ccMsg(ch, 18, cc7Of(posOf14(x)))] : msbLsb(ch, k.cc[0], k.cc[3], x)));
  if (axis.includes('y')) out.push(...(k.sysex ? [ccMsg(ch, 19, cc7Of(posOf14(y)))] : msbLsb(ch, k.cc[1], k.cc[4], y)));
  return out;
}
/** The finger leaves at (x, y) throwing the ball with velocity vx, vy (-8192..8191): positions, velocities (14-bit
 *  two's complement), touch off, as the modwave sends a throw; with "18-19 + SysEx" the Kaoss SysEx. */
export function kaossRelease(assign, ch, x, y, vx = 0, vy = 0) {
  const k = kaossOf(assign);
  if (k.sysex) return [kaossSysex(ch, x, y, vx, vy)];
  const v = (n) => clamp(n | 0, -0x2000, 0x1fff) & 0x3fff;
  return [...msbLsb(ch, k.cc[0], k.cc[3], x), ...msbLsb(ch, k.cc[1], k.cc[4], y),
    ...msbLsb(ch, k.cc[5], k.cc[6], v(vx)), ...msbLsb(ch, k.cc[7], k.cc[8], v(vy)), ccMsg(ch, k.cc[2], 0)];
}
/** A throw velocity for a finger speed in pad widths per second, on the modwave's own scale (x 163.83 per unit of its
 *  speed, FUN_004fc8a0): the ball goes as fast as the finger. Live 2026-12-21: throws of 3000 and 4000 sent the ball
 *  bouncing at about 19.7 and 23.6 pad widths a second (152 and 169 per pad width a second; the link's ball reads).
 *  Full scale (8191): 50 pad widths a second. */
export const THROW_SCALE = 163.83;
export const throwValue = (padsPerSecond) => clamp(Math.round(padsPerSecond * THROW_SCALE), -0x2000, 0x1fff);

// ------------------------------------------------------------------ the MIDI page's data
// Bytes: 0-3 Mod Knob 1-4 (CC value), 4 Scale Select (0 / 127), 5 Set List slot (0-63, 127 none), 6 Kaoss Physics CC
// Assignment (1-5), 7-8 Kaoss X, 9-10 Kaoss Y (14-bit), 11 touch, 12-13 / 14-15 the throw's velocity X / Y (signed),
// 16 the Global Channel the modwave reported (0-15, 127 not known), 17-20 the Mod Knob CCs (X-ParameterList), 21 the
// Scale Select CC, 22-25 a Mod Knob is bipolar (X-ParameterList "default" 64).
export const AT = Object.freeze({ knob: 0, scale: 4, slot: 5, kaossCc: 6, kx: 7, ky: 9, touch: 11, vx: 12, vy: 14, gch: 16, knobCc: 17, scaleCc: 21, bipolar: 22 });
export const PANEL_SIZE = 26;
export const NO_SLOT = 127;
const NO_CHANNEL = 127;
const rd14 = (d, at) => (d[at] << 8) | d[at + 1];
const wr14 = (d, at, v) => { d[at] = (v >> 8) & 0xff; d[at + 1] = v & 0xff; };
const rdS16 = (d, at) => { const v = rd14(d, at); return v >= 0x8000 ? v - 0x10000 : v; };

export function initPanel() {
  const d = new Uint8Array(PANEL_SIZE);
  d[AT.slot] = NO_SLOT;
  d[AT.kaossCc] = KAOSS_DEFAULT;
  wr14(d, AT.kx, 0x2000);
  wr14(d, AT.ky, 0x2000);
  d[AT.gch] = NO_CHANNEL;
  DEFAULT_CC.modKnobs.forEach((cc, i) => { d[AT.knobCc + i] = cc; });
  d[AT.scaleCc] = DEFAULT_CC.scaleSelect;
  return d;
}

/** The channel the modwave listens on: its Global Channel when it reported one (ChannelList), else the editor's. */
export const channelOf = (ctx, d) => ((d && d[AT.gch] < 16 ? d[AT.gch] : ctx?.channel ?? 0) & 15);

// The Mod Knob value: "PercentTenths Signed", -1000..+1000 tenths, unit "%". A CC moves the knob from its bottom (0)
// to its top (127), 64 the middle (FUN_004ecb90): a bipolar knob ("Continuous (-/+)") spans -100..+100 in 0.5 steps
// and shows a sign ("+15.5", "0.0", "-0.2"), a unipolar one ("Continuous (+)") spans 0..100 in 0.1 steps with no sign
// ("63.8"). The Performance Mod Knobs take only these two Types (the unit turns "Switch" back to "Continuous (-/+)").
// The value each CC gives, as the unit shows it (every CC, both Types: re/korg/modwave/midi/live/knobs/type-*.json;
// near posOf7 but not quite: its own rounding). The unit's own text (MIDI-CI) replaces these once it reports one.
const KNOB_UNIPOLAR = Object.freeze([
  0, 7, 15, 23, 31, 39, 46, 54, 62, 70, 78, 86, 93, 101, 109, 117,
  125, 132, 140, 148, 156, 164, 172, 179, 187, 195, 203, 211, 218, 226, 234, 242,
  250, 258, 265, 273, 281, 289, 297, 304, 312, 320, 328, 336, 344, 351, 359, 367,
  375, 383, 391, 398, 406, 414, 422, 430, 437, 445, 453, 461, 469, 477, 484, 492,
  500, 508, 516, 524, 532, 540, 548, 556, 564, 571, 579, 587, 595, 603, 611, 619,
  627, 635, 643, 651, 659, 667, 675, 683, 691, 699, 707, 715, 722, 730, 738, 746,
  754, 762, 770, 778, 786, 794, 802, 810, 818, 826, 834, 842, 850, 857, 865, 873,
  881, 889, 897, 905, 913, 921, 929, 937, 945, 953, 961, 969, 977, 985, 993, 1000,
]);
const KNOB_BIPOLAR = Object.freeze([
  -1000, -985, -970, -955, -940, -920, -905, -890, -875, -860, -845, -830, -815, -795, -780, -765,
  -750, -735, -720, -705, -690, -670, -655, -640, -625, -610, -595, -580, -565, -545, -530, -515,
  -500, -485, -470, -455, -440, -420, -405, -390, -375, -360, -345, -330, -315, -295, -280, -265,
  -250, -235, -220, -205, -190, -170, -155, -140, -125, -110, -95, -80, -65, -45, -30, -15,
  0, 15, 30, 50, 65, 80, 95, 110, 125, 145, 160, 175, 190, 205, 220, 240,
  255, 270, 285, 300, 320, 335, 350, 365, 380, 395, 415, 430, 445, 460, 475, 490,
  510, 525, 540, 555, 570, 590, 605, 620, 635, 650, 665, 685, 700, 715, 730, 745,
  760, 780, 795, 810, 825, 840, 860, 875, 890, 905, 920, 935, 955, 970, 985, 1000,
]);
/** The knob value (tenths) a CC 0-127 gives, as the modwave shows it. */
export const knobTenths = (cc, bipolar) => (bipolar ? KNOB_BIPOLAR : KNOB_UNIPOLAR)[clamp(cc | 0, 0, 127)];
export const tenthsText = (t) => { const s = (t / 10).toFixed(1); return s === '-0.0' ? '0.0' : t > 0 ? `+${s}` : s; };
/** A knob value as the modwave shows it: signed when bipolar, else plain. */
export const knobText = (t, bipolar) => (bipolar ? tenthsText(t) : (Math.max(0, t) / 10).toFixed(1));
/** The CC whose knob value is nearest `tenths`. */
export function ccOfTenths(tenths, bipolar) {
  let best = 0;
  for (let c = 1; c < 128; c++) if (Math.abs(knobTenths(c, bipolar) - tenths) < Math.abs(knobTenths(best, bipolar) - tenths)) best = c;
  return best;
}
/** The CC for what X-ProgramEdit reports of a knob ({value 0-127, displayValue}): from the text when it reads as a
 *  number (exact), else the value ((v - min) x 128 / (max - min), at most 127: FUN_00d1e540). */
export function knobCcFromShown(value, text, bipolar) {
  const n = Number.parseFloat(String(text ?? '').replace(/[^\d.+-]/g, ''));
  if (Number.isFinite(n)) return ccOfTenths(Math.round(n * 10), bipolar);
  return clamp(value | 0, 0, 127);
}
const unitText = (u) => (!u ? '' : u === '%' ? '%' : ` ${u}`);

// MIDI-CI partial bodies: X-ProgramEdit sends two for each change, {"/currentValues/2/displayValue": "+15.5"} then
// {"/currentValues/2/value": 74} (the unit). X-ParameterList: a renamed knob or another Performance comes as a notify
// (re-read); a knob's Type changed sends nothing for it (the unit); a MIDI CC Assign change sends {"/0/controlcc": 25}
// on the modcc subscription, one for each CC number passed (the unit, 2026-12-21) -> [[index, field, value]]
export function patchEntries(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  return Object.entries(body).flatMap(([k, v]) => {
    const m = /^\/(?:currentValues\/)?(\d+)\/(\w+)$/.exec(k);
    return m ? [[Number(m[1]), m[2], v]] : [];
  });
}

/** The current slot from ChannelList's bankPC [msb, lsb, pc] (ProgramList numbers its entries [0, 0, index]). The
 *  unit gives the slot of the current Set List that holds the current Performance, also when it was picked on the
 *  display ("Set List Slot" -1), and leaves bankPC out when no slot holds it (FUN_006b0e50; the unit): none then. */
export function slotOfBankPC(bankPC) {
  if (!Array.isArray(bankPC) || bankPC.length < 3) return NO_SLOT;
  const [msb, lsb, pc] = bankPC.map((x) => x | 0);
  return msb === 0 && lsb === 0 && pc >= 0 && pc < 64 ? pc : NO_SLOT;
}

// ------------------------------------------------------------------ MIDI-CI (the opsix's client, the modwave's words)
// The builders and parsers are the opsix's (the same Korg platform: korg-opsix-ci.js); the session and Get are
// repeated here so errors name the modwave. One session per port (Discovery declares the size the editor takes:
// 128 bytes over DIN, as the opsix needed), a Get with no reply asked once more in a new session. The modwave
// declares 128 bytes itself and sends every reply in messages of at most 125 bytes, whatever the editor declares
// (the unit: Discovery reply ... 15 00 02 00 08 00 01 00 00 F7, version 15 00 02 00, category 08, 128 bytes).
const sessions = new WeakMap();
const starting = new WeakMap();
const portOf = (g) => g.transport?.output?.name ?? '';
/** Resource of each subscribeId (the firmware's chlst, pglst, modcc, param; no "op_" prefix as the opsix's). */
export const SUBSCRIBE_IDS = Object.freeze({ chlst: 'ChannelList', pglst: 'ProgramList', modcc: 'X-ParameterList', param: 'X-ProgramEdit' });

export async function ciSession(api) {
  const g = api.g;
  const s = sessions.get(g);
  const port = portOf(g);
  if (s?.dev && s.port === port && !s.stale) return s;
  if (starting.has(g)) return starting.get(g);
  const run = (async () => {
    if (s?.me) { sessions.delete(g); await g.client.send(Uint8Array.from(invalidateMuid(s.me)), { noReply: true }).catch(() => {}); }
    const me = newMuid();
    const max = maxSysexFor(g.link !== undefined ? g.link : port ? link({ output: port }) : null);
    let res = null;
    try {
      res = await g.client.request(Uint8Array.from(discovery(me, max)), {
        collect: (_m, raw) => { const p = parseDiscoveryReply(raw); return !!p && p.to === me; }, complete: (list) => list.length >= 1, timeout: 2500,
      });
    } catch { res = null; }
    const raw = (res?.messages || []).map((m) => m.raw ?? m).find((r) => parseDiscoveryReply(r));
    const info = raw && parseDiscoveryReply(raw);
    if (!info) throw new Error('The modwave did not answer MIDI-CI Discovery (it needs SysEx both ways: USB, or a MIDI interface that passes SysEx).');
    const out = { me, dev: info.muid, rid: 0, info, port, max };
    sessions.set(g, out);
    await g.client.send(Uint8Array.from(peCapabilities(me, info.muid)), { noReply: true });
    return out;
  })();
  starting.set(g, run);
  try { return await run; } finally { starting.delete(g); }
}

/** Ends the editor's MIDI-CI session (Invalidate MUID: the modwave drops its subscriptions). */
export async function endSession(g) {
  const s = sessions.get(g);
  sessions.delete(g);
  if (!s?.me) return;
  const bytes = Uint8Array.from(invalidateMuid(s.me));
  if (g.client.sendNow) g.client.sendNow(bytes); else await g.client.send(bytes).catch(() => {});
}
export const sessionOf = (g) => sessions.get(g) || null;

/** Get one resource: {header, body}. A Get with no reply is asked once more in a new session. */
export async function peGet(api, header, { timeout = 6000, again = true } = {}) {
  const s = await ciSession(api);
  s.rid = (s.rid + 1) & 0x7f;
  const rid = s.rid;
  const mine = (raw) => { const p = parsePeReply(raw); return p && p.rid === rid && p.to === s.me ? p : null; };
  let res;
  try {
    res = await api.g.client.request(Uint8Array.from(peGetMessage(s.me, s.dev, rid, header)), {
      collect: (_m, raw) => !!mine(raw),
      complete: (list) => assemble(list.map((m) => mine(m.raw ?? m)).filter(Boolean)).complete,
      timeout,
    });
  } catch (err) {
    if (!again || err?.cancelled || !/^No reply/.test(err?.message || '')) throw err;
    if (sessions.get(api.g) === s) s.stale = true;
    return peGet(api, header, { timeout, again: false });
  }
  const got = assemble((res.messages || []).map((m) => mine(m.raw ?? m)).filter(Boolean));
  if (!got.complete) throw new Error(`The modwave sent only part of ${header.resource}.`);
  if (got.header?.status && got.header.status !== 200) throw new Error(`The modwave refused ${header.resource} (status ${got.header.status}).`);
  return got;
}

/** Set Property Data (0D 36): the modwave refuses every Set (it builds a 404 and sends nothing): for the probes only. */
export function peSetMessage(me, dev, rid, header, body) {
  const hb = Array.from(enc.encode(JSON.stringify(header)));
  const db = Array.from(enc.encode(JSON.stringify(body)));
  return [0xf0, 0x7e, 0x7f, 0x0d, 0x36, CI_VERSION, ...muidBytes(me), ...muidBytes(dev), rid & 0x7f, ...u14(hb.length), ...hb,
    ...u14(1), ...u14(1), ...u14(db.length), ...db, 0xf7];
}

// ------------------------------------------------------------------ the unit's own channel messages
/** The page's data after a channel message the modwave sent (its knobs, pad, slot buttons: the chart's "transmitted"
 *  column): a new array, or null when nothing changed. Only on the Global Channel once it is known. */
export function applyChannel(raw, d) {
  if (!raw || raw.length < 2 || raw[0] >= 0xf0) return null;
  const st = raw[0] & 0xf0;
  if (d[AT.gch] < 16 && (raw[0] & 15) !== d[AT.gch]) return null;
  const n = Uint8Array.from(d);
  if (st === 0xc0) { if (raw[1] < 64) n[AT.slot] = raw[1]; }
  else if (st === 0xb0 && raw.length >= 3) {
    const [, cc, v] = raw;
    const knob = [0, 1, 2, 3].find((i) => d[AT.knobCc + i] === cc);
    const k = kaossOf(d[AT.kaossCc]);
    if (knob !== undefined) n[AT.knob + knob] = v;
    else if (cc === d[AT.scaleCc]) n[AT.scale] = v >= 64 ? 127 : 0;
    else if (k.sysex && (cc === 18 || cc === 19)) { wr14(n, cc === 18 ? AT.kx : AT.ky, u14Of(posOf7(v))); n[AT.touch] = 1; }
    else if (!k.sysex && k.cc.includes(cc)) {
      const at = [AT.kx, AT.ky, -1, AT.kx, AT.ky, AT.vx, AT.vx, AT.vy, AT.vy][k.cc.indexOf(cc)];
      const msb = [0, 1, 5, 7].includes(k.cc.indexOf(cc));
      if (at < 0) n[AT.touch] = v >= 64 ? 1 : 0;
      else if (at === AT.kx || at === AT.ky) wr14(n, at, msb ? v << 7 : (rd14(n, at) & ~0x7f) | v);
      else {
        const u = msb ? v << 7 : (rd14(n, at) & 0x3f80) | v;
        const s = u >= 0x2000 ? u - 0x4000 : u;
        wr14(n, at, s & 0xffff);
      }
    }
  }
  return n.some((x, i) => x !== d[i]) ? n : null;
}

// ------------------------------------------------------------------ the MIDI page
const FOLLOWED = ['ChannelList', 'X-ParameterList', 'X-ProgramEdit', 'ProgramList'];
const FOLLOW_TITLE = 'Following the modwave (MIDI-CI)';

/**
 * The modwave's MIDI page and what keeps it in step with the unit. `key` is the object's key in the definition (its
 * slot names are kept under it: the Set List slot list reads them).
 */
export function modwaveMidi({ key = 'midi', page = 'MIDI', label = 'MIDI', icon = '◆' } = {}) {
  // what the unit said last: the knobs' names and texts (a text holds while the value is the one it was shown for),
  // the current Performance's name
  const state = { knobs: [0, 1, 2, 3].map(() => ({ name: '', v: -1, text: '' })), title: '', setList: '' };
  const follows = new WeakMap(); // g -> {me, off}

  const knobFormat = (i, bipolar) => (v) => (state.knobs[i].v === v && state.knobs[i].text ? state.knobs[i].text : `${knobText(knobTenths(v, bipolar), bipolar)}%`);
  const knobParam = (i) => ({
    key: `knob${i + 1}`, label: `Mod Knob ${i + 1}`, group: 'Mod Knobs', offset: AT.knob + i, min: 0, max: 127, control: 'knob',
    send: (v, ctx, d) => ccMsg(channelOf(ctx, d), d ? d[AT.knobCc + i] : DEFAULT_CC.modKnobs[i], v),
    format: knobFormat(i, false),
    dynamic: (d) => ({
      label: state.knobs[i].name || `Mod Knob ${i + 1}`,
      format: knobFormat(i, !!d[AT.bipolar + i]),
      help: `Performance Mod Knob ${i + 1}${state.knobs[i].name ? ` ("${state.knobs[i].name}")` : ''}: CC ${d[AT.knobCc + i]} on the Global Channel moves it as its panel knob does (an edit of the Performance). Its name and the modwave's own text come from the unit (MIDI-CI).`,
    }),
  });
  const pl = programList({ object: key, count: 64, label: slotLabel, slot: (v) => (v < 64 ? [v >> 4, v & 15] : null) });
  const tap = (ctx, d) => {
    const ch = channelOf(ctx, d);
    return [...kaossDown(d[AT.kaossCc], ch, rd14(d, AT.kx), rd14(d, AT.ky)), ...kaossRelease(d[AT.kaossCc], ch, rd14(d, AT.kx), rd14(d, AT.ky))];
  };
  const axisSend = (axis) => (v, ctx, d) => {
    if (!d) return null;
    if (!d[AT.touch]) return tap(ctx, d); // finger up: put the ball there and let it go (no velocity)
    return kaossMove(d[AT.kaossCc], channelOf(ctx, d), rd14(d, AT.kx), rd14(d, AT.ky), axis);
  };
  const posText = (v) => (posOf14(v) * 100).toFixed(1);

  const params = [
    ...[0, 1, 2, 3].map(knobParam),
    {
      key: 'kaossX', label: 'Kaoss X', group: 'Kaoss Physics', offset: AT.kx, size: 2, min: 0, max: 0x3fff, format: posText, send: axisSend('x'),
      help: 'The x-y pad\'s X position (0 left, 100 right), sent as the Kaoss Physics CC Assignment says. With Touch off it puts the ball there and lets it go.',
    },
    {
      key: 'kaossY', label: 'Kaoss Y', group: 'Kaoss Physics', offset: AT.ky, size: 2, min: 0, max: 0x3fff, format: posText, send: axisSend('y'),
      help: 'The x-y pad\'s Y position (0 bottom, 100 top), sent as the Kaoss Physics CC Assignment says. With Touch off it puts the ball there and lets it go.',
    },
    {
      key: 'kaossTouch', label: 'Touch', group: 'Kaoss Physics', offset: AT.touch, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch',
      send: (v, ctx, d) => {
        if (!d) return null;
        const ch = channelOf(ctx, d);
        return v ? kaossDown(d[AT.kaossCc], ch, rd14(d, AT.kx), rd14(d, AT.ky))
          : kaossRelease(d[AT.kaossCc], ch, rd14(d, AT.kx), rd14(d, AT.ky), rdS16(d, AT.vx), rdS16(d, AT.vy));
      },
      help: 'A finger on the x-y pad: On holds the ball at Kaoss X / Y, Off lets it go (the pad above throws it). The touch CC (20 with "18-20, 105-110"); with "18-19 + SysEx" CC 18 / 19 hold it and a SysEx lets it go. [name inferred: the unit has no word for it]',
    },
    {
      key: 'kaossCc', label: 'Kaoss Physics CC Assignment', group: 'Kaoss Physics', offset: AT.kaossCc, min: 1, max: 5, options: KAOSS.map((k) => [k.value, k.text]),
      help: 'The CCs the modwave takes for its x-y pad (UTILITY > MIDI & USB, a global setting). MIDI cannot read it: set it here as it is on the modwave (the USB link reads it). Not sent.',
    },
    {
      key: 'slot', label: 'Set List Slot', group: 'Performance', offset: AT.slot, min: 0, max: 127, options: pl.options,
      dynamic: (d, ctx) => {
        const o = pl.dynamic(d, ctx).options;
        return { options: d[AT.slot] === NO_SLOT ? [...o, [NO_SLOT, state.title || '-1']] : o };
      },
      send: (v, ctx, d) => (v < 64 ? programChange(channelOf(ctx, d), v) : null),
      help: 'A slot of the modwave\'s current Set List (program change 0-63 on the Global Channel; it loads that Performance: unsaved edits of the current one are lost). Names from the modwave (MIDI-CI). A name without a slot: the Performance was selected on the display.',
    },
    {
      key: 'scale', label: 'Scale Select', group: 'Performance', offset: AT.scale, min: 0, max: 127, options: [[0, 'Scale 1'], [127, 'Scale 2']],
      send: (v, ctx, d) => ccMsg(channelOf(ctx, d), d ? d[AT.scaleCc] : DEFAULT_CC.scaleSelect, v >= 64 ? 127 : 0),
      help: 'Scale 1 or 2 (CC 9 on the Global Channel: 0-63 / 64-127). With Global Scale On it sets the global Active Scale (a stored setting), else the Performance\'s scale. MIDI cannot read it: the page shows what was sent last.',
    },
    {
      key: 'scaleCc', label: 'Scale Select', group: 'MIDI CC Assign', offset: AT.scaleCc, min: 1, max: 119, control: 'cc',
      help: 'The CC the modwave takes for Scale Select (UTILITY > MIDI CC Assign, default 9). MIDI cannot read it: set it as it is on the modwave. Not sent.',
    },
    ...[0, 1, 2, 3].map((i) => ({
      key: `knobCc${i + 1}`, label: `Mod Knob ${i + 1}`, group: 'MIDI CC Assign', offset: AT.knobCc + i, min: 0, max: 127, control: 'cc', readOnly: true,
      help: `The CC of Performance Mod Knob ${i + 1} (UTILITY > MIDI CC Assign, default ${DEFAULT_CC.modKnobs[i]}), as the modwave reports it (MIDI-CI). Changed on the modwave or over the USB link.`,
    })),
    {
      key: 'gch', label: 'Global Channel', group: 'MIDI CC Assign', offset: AT.gch, min: 0, max: 127, readOnly: true,
      options: [...Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]), [NO_CHANNEL, '-']],
      help: 'The modwave\'s Global Channel (UTILITY > MIDI & USB), as it reports it (MIDI-CI): the page sends on it. Before it is known, the editor\'s channel.',
    },
  ];

  /** The page's data from MIDI-CI: X-ParameterList (names, CCs, bipolar), X-ProgramEdit (values, texts), ChannelList
   *  (Global Channel, current Performance and slot). */
  function panelFromPe({ parameterList, programEdit, channelList } = {}, base = initPanel()) {
    const d = Uint8Array.from(base);
    if (Array.isArray(parameterList)) {
      parameterList.slice(0, 4).forEach((x, i) => {
        if (Number.isInteger(x?.controlcc) && x.controlcc >= 0 && x.controlcc < 128) d[AT.knobCc + i] = x.controlcc;
        if (Number.isInteger(x?.default)) d[AT.bipolar + i] = x.default === 64 ? 1 : 0; // 64: "Continuous (-/+)" (FUN_00d1ffc0)
        if (typeof x?.name === 'string') state.knobs[i].name = x.name.trim();
      });
    }
    const cur = Array.isArray(programEdit?.currentValues) ? programEdit.currentValues : [];
    cur.slice(0, 4).forEach((x, i) => {
      if (!x || typeof x !== 'object') return;
      if (typeof x.name === 'string') state.knobs[i].name = x.name.trim();
      d[AT.knob + i] = knobCcFromShown(x.value, x.displayValue, !!d[AT.bipolar + i]);
      state.knobs[i].v = d[AT.knob + i];
      if (typeof x.displayUnit === 'string') state.knobs[i].unit = x.displayUnit;
      state.knobs[i].text = x.displayValue == null ? '' : `${x.displayValue}${unitText(state.knobs[i].unit ?? '%')}`;
    });
    const ch = Array.isArray(channelList) ? channelList[0] : channelList;
    if (ch && typeof ch === 'object') {
      // "channel" 1-16 (the unit: 1 on Global Channel 1)
      if (Number.isInteger(ch.channel) && ch.channel >= 1 && ch.channel <= 16) d[AT.gch] = ch.channel - 1;
      d[AT.slot] = slotOfBankPC(ch.bankPC);
      if (typeof ch.programTitle === 'string') state.title = ch.programTitle.trim();
      // the current Set List's name: the ProgramList link's title (resId "setlist")
      const sl = Array.isArray(ch.links) ? ch.links.find((x) => x?.resource === 'ProgramList') : null;
      if (typeof sl?.title === 'string') state.setList = sl.title.trim();
    }
    return d;
  }

  async function fetchPanel(api) {
    const g = api.g;
    const pList = await peGet(api, { resource: 'X-ParameterList' }).catch(() => ({ body: null }));
    const chList = await peGet(api, { resource: 'ChannelList' }).catch(() => ({ body: null }));
    const { body } = await peGet(api, { resource: 'X-ProgramEdit' });
    // a new MIDI-CI session (the modwave took a new MUID, or another port): follow it again
    const f = follows.get(g);
    if (f && f.me !== sessionOf(g)?.me) follow(api).catch(() => {});
    return panelFromPe({ parameterList: pList.body, programEdit: body, channelList: chList.body }, g.objectData[key] || initPanel());
  }

  /** The 16 names of a bank (A-D) of the current Set List (MIDI-CI ProgramList, read a bank at a time). */
  async function scanBank(api, bank, onName, shouldStop) {
    if (shouldStop?.()) return;
    const { body } = await peGet(api, { resource: 'ProgramList', offset: bank * 16, limit: 16 });
    for (const [k, p] of (Array.isArray(body) ? body : []).entries()) {
      const n = Array.isArray(p?.bankPC) ? p.bankPC[2] | 0 : bank * 16 + k;
      if (n >> 4 === bank) onName(n & 15, String(p?.title ?? '').trim());
    }
  }

  async function rescanNames(api) {
    const g = api.g;
    try {
      for (const [bank] of SET_LIST_BANKS) await scanBank(api, bank, (i, name) => g.setSlotName?.(key, bank, i, name));
    } catch { /* read again on the next change */ }
  }

  /** Subscribe to the four resources; apply what the modwave reports, and the CCs / program changes it sends. Once per
   *  MIDI-CI session (another port, another session); closing the editor ends it. */
  async function follow(api) {
    const g = api.g;
    const s = await ciSession(api);
    if (follows.get(g)?.me === s.me) return;
    follows.get(g)?.off();
    if (!g.modwaveMidiEnds && typeof g.on === 'function') {
      g.modwaveMidiEnds = true;
      g.on('destroyed', () => { follows.get(g)?.off(); endSession(g); });
    }
    const ids = { ...SUBSCRIBE_IDS };
    for (const resource of FOLLOWED) {
      s.rid = (s.rid + 1) & 0x7f;
      const rid = s.rid;
      try {
        const res = await g.client.request(Uint8Array.from(subscribeMessage(s.me, s.dev, rid, { command: 'start', resource })), {
          match: (_m, raw) => { const p = parseSubscription(raw); return !!p && p.sub === 0x39 && p.rid === rid && p.to === s.me; }, timeout: 2500,
        });
        const p = parseSubscription(res.raw ?? res);
        if (p?.header?.subscribeId) ids[p.header.subscribeId] = resource;
      } catch { /* not followed: the page reads on demand */ }
    }
    const t = { reread: null, names: null, paint: null };
    let rereading = false;
    const reread = async () => {
      if (rereading) return;
      rereading = true;
      try { g.setObjectData(key, await fetchPanel(api)); } catch { /* read again on the next change */ } finally { rereading = false; }
    };
    const later = (k, ms, fn) => { if (!t[k]) t[k] = setTimeout(() => { t[k] = null; fn(); }, ms); };
    const put = (d) => {
      const cur = g.objectData[key] || initPanel();
      if (!d.some((x, i) => x !== cur[i])) return;
      // in place: the pad and the page keep the array they hold
      if (g.objectData[key]?.length === d.length) g.objectData[key].set(d); else g.objectData[key] = d;
      later('paint', 250, () => g.emit?.('object', key)); // a moving pad or knob repaints four times a second at most
    };
    const onMsg = (_m, raw) => {
      const kx = parseKaossSysex(raw);
      if (kx) {
        const d = Uint8Array.from(g.objectData[key] || initPanel());
        wr14(d, AT.kx, kx.x); wr14(d, AT.ky, kx.y); d[AT.touch] = 0;
        put(d);
        return;
      }
      const p = parseSubscription(raw);
      if (!p || p.sub !== 0x38 || p.to !== s.me) return;
      if (p.chunk === p.chunks) g.client.send(Uint8Array.from(subscriptionOk(s.me, s.dev, p.rid))).catch(() => {});
      const what = ids[p.header?.subscribeId] || '';
      const cmd = p.header?.command;
      if (cmd === 'end') return;
      if (what === 'ProgramList') { later('names', 1000, () => rescanNames(api)); return; }
      if (cmd !== 'partial' || p.chunks > 1 || !['X-ProgramEdit', 'X-ParameterList'].includes(what)) { later('reread', 150, reread); return; }
      let body = null;
      try { body = JSON.parse(dec.decode(p.data)); } catch { later('reread', 150, reread); return; }
      const d = Uint8Array.from(g.objectData[key] || initPanel());
      for (const [i, field, value] of patchEntries(body)) {
        if (i > 3) continue;
        const kn = state.knobs[i];
        if (field === 'name') kn.name = String(value ?? '').trim();
        else if (what === 'X-ParameterList') {
          if (field === 'controlcc' && Number.isInteger(value) && value >= 0 && value < 128) d[AT.knobCc + i] = value;
          if (field === 'default' && Number.isInteger(value)) d[AT.bipolar + i] = value === 64 ? 1 : 0;
        } else if (field === 'displayValue') {
          // a knob's Type changed on the unit comes only as its new text: a sign where the page has it unipolar (or
          // none where bipolar) says so; read X-ParameterList again
          const sign = /^\s*[+-]/.test(String(value ?? ''));
          if (Number.parseFloat(value) && sign !== !!d[AT.bipolar + i]) { d[AT.bipolar + i] = sign ? 1 : 0; later('reread', 150, reread); }
          d[AT.knob + i] = knobCcFromShown(d[AT.knob + i], value, !!d[AT.bipolar + i]);
          kn.v = d[AT.knob + i];
          kn.text = `${value}${unitText(kn.unit ?? '%')}`;
        } else if (field === 'displayUnit') kn.unit = String(value ?? '');
        else if (field === 'value' && Number.isInteger(value)) {
          // each change comes as two partials, the text then the value; the value is (v - min) x 128 / range, not
          // the CC that gives v: the CC read from a numeric text stands
          const fromText = kn.text && kn.v === d[AT.knob + i] && Number.isFinite(Number.parseFloat(kn.text));
          if (!fromText) d[AT.knob + i] = clamp(value, 0, 127);
        }
      }
      put(d);
      if (patchEntries(body).some(([, f]) => f === 'name')) later('paint', 0, () => g.emit?.('object', key));
    };
    const onChannel = (raw) => {
      const next = applyChannel(raw, g.objectData[key] || initPanel());
      if (next) put(next);
    };
    g.client.on('unsolicited', onMsg);
    const offMidi = typeof g.transport?.on === 'function' ? g.transport.on('midi', onChannel) : null;
    follows.set(g, {
      me: s.me, ids,
      off: () => { g.client.off?.('unsolicited', onMsg); if (typeof offMidi === 'function') offMidi(); for (const k of Object.keys(t)) clearTimeout(t[k]); },
    });
  }

  const slots = {
    label: 'Set List', banks: SET_LIST_BANKS, count: 16,
    slotLabel: (bank, i) => slotLabel(bank * 16 + i), needs: ['sysex', 'reply'], recallNeeds: 'pc', namesOnOpen: true,
    autoNames: SET_LIST_BANKS.map(([b]) => b), // the 64 names at connect (four short Gets): the slot list shows them
    scanBank,
    name: () => state.title, // the slot's name after Edit: the Performance the modwave reports (ChannelList)
    recall: (bank, i, ctx) => programChange(channelOf(ctx, ctx?.data?.[key]), bank * 16 + i),
    fetch: async (api, bank, i) => {
      api.send(programChange(channelOf(api.ctx, api.g.objectData[key]), bank * 16 + i));
      await sleep(400);
      return fetchPanel(api);
    },
    note: () => `The 64 slots of the modwave's current Set List${state.setList ? ` ("${state.setList}")` : ''}, names from the modwave (MIDI-CI). Edit selects a slot (unsaved edits on the modwave are lost) and reads its Mod Knobs.`,
  };

  const object = {
    key, page, icon, label, size: PANEL_SIZE,
    init: initPanel, params, cols: 3, autoLoad: true, needs: ['sysex', 'reply'],
    fetch: fetchPanel,
    layout: [{ group: 'Mod Knobs' }, { group: 'Kaoss Physics' }, { group: 'Performance' }, { group: 'MIDI CC Assign' }],
    groupInfo: {
      'Mod Knobs': { note: 'The Performance Mod Knobs, named as on the modwave. Turning one edits the Performance as its knob does.' },
      'Kaoss Physics': { note: 'Drag on the pad as on the modwave\'s x-y pad; let go to throw the ball.', draw: kaossPadDraw },
      'MIDI CC Assign': { note: 'UTILITY > MIDI CC Assign and the Global Channel, as the modwave has them.' },
    },
    namesFrom: [key],
    note: 'Sent on the modwave\'s Global Channel. Names, values and texts come from the modwave (MIDI-CI) and follow it.',
    name: () => state.title,
    slots,
  };

  const connectTask = { label: FOLLOW_TITLE, needs: ['sysex', 'reply'], run: follow };
  return { object, connectTask, follow, fetchPanel, panelFromPe, scanBank, rescanNames, params, state, slots };
}

// ------------------------------------------------------------------ the Kaoss Physics pad (groupInfo draw)
/** An x-y pad over Kaoss X / Y / Touch: drag sends the positions with Touch held; letting go throws the ball with
 *  the finger's speed (the throw's velocity goes into the data before Touch Off sends it). (0, 0) is the lower left. */
export function kaossPadDraw({ data, set, prev }) {
  let el = prev;
  if (!el) {
    const dot = h('div.mw-kaoss-dot', { style: { position: 'absolute', width: '14px', height: '14px', margin: '-7px 0 0 -7px', borderRadius: '50%', background: 'var(--accent, #e07020)', pointerEvents: 'none' } });
    el = h('div.mw-kaoss', {
      title: 'Kaoss Physics x-y pad',
      style: { position: 'relative', width: '100%', maxWidth: '220px', height: '160px', border: '1px solid var(--line, #888)', borderRadius: '6px', touchAction: 'none', cursor: 'crosshair', background: 'var(--panel-2, rgba(127,127,127,.08))' },
    }, dot);
    el.mwDot = dot;
    let track = null;
    const at = (e) => {
      const r = el.getBoundingClientRect?.() || { left: 0, top: 0, width: 1, height: 1 };
      return [clamp((e.clientX - r.left) / (r.width || 1), 0, 1), clamp(1 - (e.clientY - r.top) / (r.height || 1), 0, 1), e.timeStamp ?? Date.now()];
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture?.(e.pointerId);
      const [x, y, t] = at(e);
      track = [[x, y, t]];
      const d = el.mwData;
      wr14(d, AT.kx, u14Of(x)); wr14(d, AT.ky, u14Of(y)); wr14(d, AT.vx, 0); wr14(d, AT.vy, 0);
      el.mwSet('kaossTouch', 1);
    });
    el.addEventListener('pointermove', (e) => {
      if (!track) return;
      const [x, y, t] = at(e);
      track.push([x, y, t]);
      if (track.length > 12) track.shift();
      el.mwSet('kaossX', u14Of(x));
      el.mwSet('kaossY', u14Of(y));
    });
    const up = (e) => {
      if (!track) return;
      const [x, y, t] = at(e);
      track.push([x, y, t]);
      const from = track.find((p) => t - p[2] <= 80) || track[0];
      const dt = Math.max(1, t - from[2]) / 1000;
      const d = el.mwData;
      wr14(d, AT.kx, u14Of(x)); wr14(d, AT.ky, u14Of(y));
      wr14(d, AT.vx, throwValue((x - from[0]) / dt) & 0xffff);
      wr14(d, AT.vy, throwValue((y - from[1]) / dt) & 0xffff);
      track = null;
      el.mwSet('kaossTouch', 0);
      wr14(el.mwData, AT.vx, 0); wr14(el.mwData, AT.vy, 0);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  el.mwData = data;
  el.mwSet = set;
  el.mwDot.style.left = `${posOf14(rd14(data, AT.kx)) * 100}%`;
  el.mwDot.style.top = `${(1 - posOf14(rd14(data, AT.ky))) * 100}%`;
  el.mwDot.style.opacity = data[AT.touch] ? '1' : '0.6';
  return el;
}

// ------------------------------------------------------------------ global (universal SysEx; the unit cannot be read)
// FUN_0068a5f0 (device byte 7F or the Global Channel): master fine tuning sets Master Tune to
// trunc((v - 8192) x 100 / 8192) cents (-50..+50); master coarse tuning sets Transpose to MSB - 64 (-12..+12); both
// are kept by the modwave. Master volume (exactly 8 bytes): an output gain (v / 16383)^2, not stored (FUN_00686a80).
const universal = (sub, v14) => [0xf0, 0x7f, 0x7f, 0x04, sub, v14 & 0x7f, (v14 >> 7) & 0x7f, 0xf7];
/** The fine tuning value the modwave turns into exactly `cents` (it truncates toward zero). */
export const tuneValue = (cents) => 8192 + Math.sign(cents) * Math.ceil((Math.abs(cents) * 8192) / 100);
/** Master Tune as the modwave shows it: "+1 cents (440.25 Hz)". */
export const tuneText = (c) => `${c > 0 ? '+' : ''}${c} cents (${(440 * 2 ** (c / 1200)).toFixed(2)} Hz)`;
export const GLOBAL_SIZE = 4;
export const GLOBAL_PARAMS = [
  { key: 'volume', label: 'Master Volume', group: 'Master', offset: 0, size: 2, min: 0, max: 16383, format: (v) => `${Math.round((v / 16383) * 100)}%`, send: (v) => universal(1, v), help: 'An output level the modwave applies until it is switched off; not one of its settings (universal SysEx F0 7F 7F 04 01).' },
  { key: 'fine', label: 'Master Tune', group: 'Master', offset: 2, min: 0, max: 100, format: (v) => tuneText(v - 50), send: (v) => universal(3, tuneValue(v - 50)), help: 'The modwave\'s Master Tune (UTILITY), -50 to +50 cents; the modwave keeps it (universal SysEx master fine tuning, F0 7F 7F 04 03).' },
  { key: 'coarse', label: 'Transpose', group: 'Master', offset: 3, min: 52, max: 76, format: (v) => `${v > 64 ? '+' : ''}${v - 64}`, send: (v) => universal(4, v << 7), help: 'The modwave\'s global Transpose (UTILITY), -12 to +12 semitones; the modwave keeps it (universal SysEx master coarse tuning, F0 7F 7F 04 04).' },
];
export const initGlobal = () => Uint8Array.of(0x3f, 0xff, 50, 64);
/** The Global page object (key 'global'). */
export const globalObject = ({ key = 'global' } = {}) => ({
  key, page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_SIZE, init: initGlobal, params: GLOBAL_PARAMS, cols: 3,
  note: 'The modwave takes these but cannot report them over MIDI: the page shows the values sent last. Master Tune and Transpose change its stored settings.',
});

// ------------------------------------------------------------------ connection
const LINK_ALL = ['sysex', 'cc', 'pc', 'notes', 'reply'];
/** def.link: the modwave's own USB MIDI port, or DIN through an interface. The OS takes both alike (one receiver). */
export function link({ output = '', input = '' } = {}) {
  if (/modwave/i.test(output) || /modwave/i.test(input)) {
    return { key: 'usb', label: `USB ("${output || input}")`, short: 'USB', can: LINK_ALL, note: 'USB MIDI: every MIDI message both ways. (Performances, programs and wavetables travel over the USB network link, not MIDI.)' };
  }
  return { key: 'din', label: `MIDI ("${output}")`, short: 'DIN', can: LINK_ALL, note: 'DIN MIDI: the modwave takes the same messages as over USB (not checked on a unit). Its MIDI-CI replies come in messages of at most 125 bytes; the interface must pass SysEx both ways.' };
}
export const LINK_NEEDS = Object.freeze({ reply: 'a two-way connection (USB, or DIN MIDI IN and OUT)', sysex: 'a connection that carries SysEx' });
export const PORTS = Object.freeze({ input: /modwave/i, output: /modwave/i });

/** def.isOwn: the modwave's identity reply, MIDI-CI, Kaoss SysEx. */
export const isOwn = (raw) => !!parseIdentity(raw) || (raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x0d) || !!parseKaossSysex(raw);
/** def.isRequest: what the editor sends asking for a reply. */
export const isRequest = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && ((raw[3] === 0x06 && raw[4] === 0x01) || (raw[3] === 0x0d && [0x70, 0x30, 0x34, 0x36, 0x38].includes(raw[4])));

const CI_NAMES = {
  0x70: 'Discovery', 0x71: 'Discovery reply', 0x7e: 'Invalidate MUID', 0x20: 'Profile inquiry', 0x40: 'Process inquiry',
  0x30: 'PE capabilities inquiry', 0x31: 'PE capabilities reply', 0x34: 'Get property', 0x35: 'Get property reply',
  0x36: 'Set property', 0x37: 'Set property reply', 0x38: 'Subscription', 0x39: 'Subscription reply',
};
/** def.describe: the modwave's SysEx in words (the monitor). */
export function describe(raw) {
  if (!raw?.length || raw[0] !== 0xf0) return null;
  const id = parseIdentity(raw);
  if (id) return `Identity reply: ${id.label}, OS ${id.os}, Global Channel ${id.channel + 1}`;
  if (raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x01) return 'Identity request';
  if (raw[1] === 0x7e && raw[3] === 0x0d) {
    const what = CI_NAMES[raw[4]];
    const p = parsePeReply(raw, [0x34, 0x35, 0x36, 0x37, 0x38, 0x39]);
    return what ? `MIDI-CI ${what}${p?.header ? ` ${JSON.stringify(p.header)}` : ''}${p && p.chunks > 1 ? ` (chunk ${p.chunk}/${p.chunks})` : ''}` : null;
  }
  if (raw[1] === 0x7f && raw[3] === 0x04) return `Universal ${({ 1: 'master volume', 3: 'master fine tuning', 4: 'master coarse tuning' })[raw[4]] || 'device control'} ${raw[5] | (raw[6] << 7)}`;
  const k = parseKaossSysex(raw);
  if (k) return `Kaoss Physics throw: X ${(posOf14(k.x) * 100).toFixed(1)}, Y ${(posOf14(k.y) * 100).toFixed(1)}, velocity ${k.vx} / ${k.vy}`;
  if (raw[1] === 0x42 && raw[2] === 0x22) return 'Korg factory test SysEx (the modwave takes it only on its test page)';
  return null;
}

// ------------------------------------------------------------------ demo unit
// A modwave 2.2.1 on Global Channel 1, as the unit answered (re/korg/modwave/midi/live): identity, MIDI-CI (Discovery,
// Get in messages of at most 125 bytes, Subscription with partials and notifies), Mod Knob / Scale / Kaoss CCs,
// program changes, universal SysEx. The Mod Knobs are those of the factory Performance "Cassini".
export function simulate({ gch = 0, model = 0 } = {}) {
  const unit = {
    gch, slot: 0, scale: 0, volume: 16383, tune: 0, transpose: 0, kaoss: { x: 0x2000, y: 0x2000, touch: 0 },
    knobs: [['Balance', -2, true], ['Envelope', 0, true], ['Animator', 0, false], ['Process', 638, false]].map(([name, tenths, bipolar], i) => ({ name, tenths, bipolar, cc: DEFAULT_CC.modKnobs[i] })),
    names: Array.from({ length: 64 }, (_, i) => `Demo ${slotLabel(i)}`),
    setList: 'Demo Set List',
    subs: new Map(), // subscribeId -> initiator MUID
    known: new Set(), // initiators' MUIDs Discovery has seen
  };
  let me = 0x0234567;
  // "value" in X-ProgramEdit: (v - min) x 128 / range, at most 127 (FUN_00d1e540; the unit)
  const knobValue = (k) => clamp(Math.floor(((k.tenths - (k.bipolar ? -1000 : 0)) * 128) / (k.bipolar ? 2000 : 1000)), 0, 127);
  const shown = (k) => knobText(k.tenths, k.bipolar);
  // the header and data of a message take at most 101 bytes (125 with the rest), the header in the first only
  const ciMsg = (sub, to, rid, header, body) => {
    const data = body === undefined ? [] : Array.from(enc.encode(JSON.stringify(body)));
    const hb = Array.from(enc.encode(JSON.stringify(header)));
    const parts = [];
    for (let at = 0, k = 0; k === 0 || at < data.length; k++) { const n = 101 - (k ? 0 : hb.length); parts.push(data.slice(at, at + n)); at += n; }
    return parts.map((part, k) => Uint8Array.from([0xf0, 0x7e, 0x7f, 0x0d, sub, CI_VERSION, ...muidBytes(me), ...muidBytes(to), rid & 0x7f,
      ...u14(k ? 0 : hb.length), ...(k ? [] : hb), ...u14(parts.length), ...u14(k + 1), ...u14(part.length), ...part, 0xf7]));
  };
  const notify = (id, header, body) => (unit.subs.has(id) ? ciMsg(0x38, unit.subs.get(id), 0, { command: header, subscribeId: id }, body) : []);
  const resources = {
    ResourceList: () => [{ resource: 'DeviceInfo' }, { resource: 'ChannelList', canSubscribe: true }, { resource: 'ProgramList', canSubscribe: true }, { resource: 'JSONSchema' },
      { resource: 'X-ParameterList', canSet: 'none', canSubscribe: true, schema: { title: 'Parameter List', type: 'object', $ref: 'midi+jsonschema://parameterListSchema' } },
      { resource: 'X-ProgramEdit', canSet: 'none', canSubscribe: true, schema: { title: 'Program Edit', type: 'object', $ref: 'midi+jsonschema://programEditSchema' } }],
    // the original reports model "original" and versionId [21, 0, 2, 0]; the mkII's and the module's strings are not known
    DeviceInfo: () => ({ manufacturerId: [66, 0, 0], manufacturer: 'KORG Inc.', familyId: [101, 1], family: 'modwave', modelId: MODELS[model].code, model: MODELS[model].key, versionId: [21, 0, 2, 0], version: '2.2.1' }),
    ChannelList: () => [{ title: 'modwave', channel: unit.gch + 1, programTitle: unit.names[unit.slot], bankPC: [0, 0, unit.slot], links: [{ resource: 'ProgramList', resId: 'setlist', title: unit.setList }, { resource: 'X-ParameterList' }, { resource: 'X-ProgramEdit' }] }],
    'X-ParameterList': () => unit.knobs.map((k) => ({ name: k.name, controlcc: k.cc, default: k.bipolar ? 64 : 0 })),
    'X-ProgramEdit': () => ({ currentValues: unit.knobs.map((k) => ({ name: k.name, value: knobValue(k), displayValue: shown(k), displayUnit: '%' })) }),
  };
  // every message is the demo unit's: [] when it sends nothing (the loopback would answer null itself)
  const handle = (b) => reply(Uint8Array.from(b)) || [];
  return { state: unit, handle };
  function reply(b) {
    const st = b[0] & 0xf0;
    if (st === 0xb0 && (b[0] & 15) === unit.gch) {
      const i = unit.knobs.findIndex((k) => k.cc === b[1]);
      if (i >= 0) {
        const k = unit.knobs[i];
        const t = knobTenths(b[2], k.bipolar);
        if (t === k.tenths) return null;
        k.tenths = t;
        // two partials: the text, then the value
        return [...notify('param', 'partial', { [`/currentValues/${i}/displayValue`]: shown(k) }), ...notify('param', 'partial', { [`/currentValues/${i}/value`]: knobValue(k) })];
      }
      if (b[1] === DEFAULT_CC.scaleSelect) unit.scale = b[2] >= 64 ? 1 : 0;
      if (b[1] === 20) unit.kaoss.touch = b[2] >= 64 ? 1 : 0;
      if (b[1] === 18) unit.kaoss.x = b[2] << 7;
      if (b[1] === 19) unit.kaoss.y = b[2] << 7;
      return null;
    }
    if (st === 0xc0 && (b[0] & 15) === unit.gch && b[1] < 64) {
      if (b[1] === unit.slot) return null; // the slot in use: nothing happens
      unit.slot = b[1];
      return [...notify('chlst', 'notify'), ...notify('modcc', 'notify'), ...notify('param', 'notify')];
    }
    if (b[0] !== 0xf0) return null;
    if (b.length === 6 && b[1] === 0x7e && (b[2] === 0x7f || b[2] === unit.gch) && b[3] === 0x06 && b[4] === 0x01) {
      return [Uint8Array.from([0xf0, 0x7e, unit.gch, 0x06, 0x02, 0x42, ...FAMILY, ...MODELS[model].code, 2, 2, 1, 0, 0xf7])];
    }
    if (b[1] === 0x7f && (b[2] === 0x7f || b[2] === unit.gch) && b[3] === 0x04) {
      const v = b[5] | (b[6] << 7);
      if (b[4] === 1 && b.length === 8) unit.volume = v;
      if (b[4] === 3) unit.tune = clamp(Math.trunc(Math.fround(v - 8192) * Math.fround(100 / 8192)), -50, 50);
      if (b[4] === 4) unit.transpose = clamp((v >> 7) - 64, -12, 12);
      return null;
    }
    if (b[1] === 0x42 && b[2] === (0x30 | unit.gch)) return null; // Kaoss SysEx: taken only with "18-19 + SysEx"
    if (b[1] !== 0x7e || b[2] !== 0x7f || b[3] !== 0x0d) return null;
    const from = muidOf(b, 6);
    const to = muidOf(b, 10);
    if (b[4] === 0x70) {
      // Discovery again from a MUID it knows: the unit sends Invalidate MUID naming it, no reply
      if (unit.known.has(from)) { unit.known.delete(from); return [Uint8Array.from([0xf0, 0x7e, 0x7f, 0x0d, 0x7e, CI_VERSION, ...muidBytes(me), 0x7f, 0x7f, 0x7f, 0x7f, ...muidBytes(from), 0xf7])]; }
      unit.known.add(from);
      // the unit's: software revision 15 00 02 00, category 08 (Property Exchange), 128 bytes
      return [Uint8Array.from([0xf0, 0x7e, 0x7f, 0x0d, 0x71, CI_VERSION, ...muidBytes(me), ...muidBytes(from), 0x42, 0, 0, ...FAMILY, ...MODELS[model].code, 0x15, 0, 2, 0, 0x08, ...muidBytes(128), 0xf7])];
    }
    if (b[4] === 0x7e) {
      const gone = muidOf(b, 14);
      if (gone === me) me = (me + 0x111) & 0x0fffffff;
      unit.known.delete(gone);
      for (const [id, m] of unit.subs) if (m === gone) unit.subs.delete(id);
      return null;
    }
    if (to !== me) return null;
    if (b[4] === 0x30) return [Uint8Array.from([0xf0, 0x7e, 0x7f, 0x0d, 0x31, CI_VERSION, ...muidBytes(me), ...muidBytes(from), 0x01, 0xf7])]; // one request at a time
    const p = parsePeReply(b, [0x34, 0x36, 0x38]);
    if (!p) return null;
    const hdr = p.header || {};
    if (b[4] === 0x36) return null; // PE Set: refused, nothing sent
    if (b[4] === 0x38) {
      if (hdr.command === 'start') {
        const id = Object.keys(SUBSCRIBE_IDS).find((k) => SUBSCRIBE_IDS[k] === hdr.resource);
        if (!id) return ciMsg(0x39, from, p.rid, { status: 404 });
        unit.subs.set(id, from);
        return ciMsg(0x39, from, p.rid, { status: 200, subscribeId: id });
      }
      if (hdr.command === 'end') { unit.subs.delete(hdr.subscribeId); return ciMsg(0x39, from, p.rid, { status: 200 }); }
      return null; // the initiator's 0D 39 answers to our notifications come as 0D 39, not here
    }
    if (hdr.resource === 'ProgramList') {
      const off = hdr.offset ?? 0;
      const lim = hdr.limit ?? 64;
      // past the end: status 200, no data (the unit)
      return ciMsg(0x35, from, p.rid, { status: 200, totalCount: 64 }, off >= 64 ? undefined : unit.names.slice(off, off + lim).map((title, k) => ({ title, bankPC: [0, 0, off + k] })));
    }
    const r = resources[hdr.resource];
    return r ? ciMsg(0x35, from, p.rid, { status: 200 }, r()) : ciMsg(0x35, from, p.rid, { status: 404 });
  }
}

// ------------------------------------------------------------------ unused MIDI commands to probe on the unit
// For the row 71 probe script (receivers.md "Candidates to probe"). Each: {id, bytes(o) -> [messages], what, expect,
// risk, needs? ('ci': a MIDI-CI session first; a text: a setting to make first), restore?(o) -> [messages], repeat?
// {bytes, count, intervalMs}: one message sent count times, before bytes()}. o = {gch: Global Channel 0-15, other: another channel, me / dev:
// the editor's and the modwave's MUIDs of a MIDI-CI session, rid}. risk: 'none' (no change expected), 'sound' (notes,
// voices or the Kaoss ball; no setting), 'state' (a running value that is not stored: restore given), 'edit' (the
// current Performance's edit buffer: not saved; reload it after), 'select' (loads another Performance: unsaved edits
// of the current one are lost; select it again after). Left out (NOT_PROBED): memory writes, the factory test SysEx,
// the updater.
const cc = (ch, n, v) => ccMsg(ch, n, v);
const ciHead = (sub, o, ver = CI_VERSION) => [0xf0, 0x7e, 0x7f, 0x0d, sub, ver, ...muidBytes(o.me), ...muidBytes(o.dev)];
const getProbe = (id, header, what) => ({ id, needs: 'ci', risk: 'none', what, expect: '0D 35 reply, status 200', bytes: (o) => [peGetMessage(o.me, o.dev, o.rid ?? 1, header)] });
export const PROBES = Object.freeze([
  // --- no change expected
  { id: 'identity-7f', risk: 'none', what: 'Identity request to all (7F)', expect: 'F0 7E <gch> 06 02 42 65 01 <model> 00 02 02 01 00 F7', bytes: () => [identityRequest(0x7f)] },
  { id: 'identity-gch', risk: 'none', what: 'Identity request to the Global Channel', expect: 'the same reply', bytes: (o) => [identityRequest(o.gch)] },
  { id: 'identity-other', risk: 'none', what: 'Identity request to another channel', expect: 'no reply', bytes: (o) => [identityRequest(o.other)] },
  { id: 'identity-7-bytes', risk: 'none', what: 'Identity request one byte longer', expect: 'no reply (only exactly 6 bytes are answered)', bytes: () => [[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0x00, 0xf7]] },
  { id: 'gm-on', risk: 'none', what: 'GM System On', expect: 'nothing (no handler)', bytes: () => [[0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7]] },
  { id: 'mts-dump-request', risk: 'none', what: 'MIDI Tuning bulk dump request, program 0', expect: 'nothing (no handler)', bytes: () => [[0xf0, 0x7e, 0x7f, 0x08, 0x00, 0x00, 0xf7]] },
  { id: 'mts-note-same', risk: 'none', what: 'MIDI Tuning single note change: A4 (69) to its own equal-tempered pitch', expect: 'nothing (no handler); if handled, no audible change', bytes: () => [[0xf0, 0x7f, 0x7f, 0x08, 0x02, 0x00, 0x01, 69, 69, 0x00, 0x00, 0xf7]] },
  { id: 'master-balance', risk: 'none', what: 'Universal master balance, centre', expect: 'nothing (only 04 01 / 03 / 04 are matched)', bytes: () => [[0xf0, 0x7f, 0x7f, 0x04, 0x02, 0x00, 0x40, 0xf7]] },
  { id: 'system-common', risk: 'none', what: 'Song Position 0, Song Select 0, Tune Request', expect: 'nothing (chart: X)', bytes: () => [[0xf2, 0, 0], [0xf3, 0], [0xf6]] },
  { id: 'kaoss-sysex-default', risk: 'none', what: 'Kaoss SysEx (centre, no velocity) with the default "18-20, 105-110"', expect: 'the ball does not move (SysEx taken only with "18-19 + SysEx")', bytes: (o) => [kaossSysex(o.gch, 0x2000, 0x2000)] },
  { id: 'rpn-bend-range', risk: 'sound', what: 'RPN 0 (bend range 2), then RPN null; CC 121 after', expect: 'no RPN handler: the bend range stays (CC 6 / 38 / 100 / 101 are modulation sources until CC 121)', bytes: (o) => [cc(o.gch, 101, 0), cc(o.gch, 100, 0), cc(o.gch, 6, 2), cc(o.gch, 38, 0), cc(o.gch, 101, 127), cc(o.gch, 100, 127), cc(o.gch, 121, 0)] },
  { id: 'nrpn', risk: 'sound', what: 'NRPN 0 / 0 data 0, then null; CC 121 after', expect: 'no NRPN handler', bytes: (o) => [cc(o.gch, 99, 0), cc(o.gch, 98, 0), cc(o.gch, 6, 0), cc(o.gch, 38, 0), cc(o.gch, 99, 127), cc(o.gch, 98, 127), cc(o.gch, 121, 0)] },
  { id: 'active-sensing', risk: 'sound', what: 'One FE while a note holds, then silence', expect: 'after 330 ms the watchdog acts (what it does: unknown, notes off?)', bytes: (o) => [[0x90 | o.gch, 60, 100], [0xfe]], restore: (o) => [[0x80 | o.gch, 60, 0]] },
  { id: 'all-sound-off', risk: 'sound', what: 'CC 120, 123-127 and 121 while notes hold', expect: 'CC 120 stops the voices, 123-127 release the notes, 121 resets controllers', bytes: (o) => [[0x90 | o.gch, 60, 100], cc(o.gch, 120, 0), [0x90 | o.gch, 64, 100], cc(o.gch, 123, 0), [0x90 | o.gch, 67, 100], cc(o.gch, 124, 0), cc(o.gch, 121, 0)] },
  { id: 'clock', risk: 'state', what: 'MIDI clock at 120 BPM for 4 s (Clock Auto or External)', expect: 'tempo 120 while the clock runs, back to the Performance\'s tempo 500 ms after it stops (Auto)', bytes: () => [], repeat: { bytes: [0xf8], count: 192, intervalMs: 20.833 } },
  { id: 'transport', risk: 'none', what: 'Start, Continue, Stop', expect: 'nothing starts (chart: Commands X; they only re-phase the clock)', bytes: () => [[0xfa], [0xfb], [0xfc]] },
  { id: 'ci-pe-capabilities', needs: 'ci', risk: 'none', what: 'PE capabilities inquiry (0D 30)', expect: '0D 31 reply', bytes: (o) => [peCapabilities(o.me, o.dev)] },
  getProbe('ci-get-resourcelist', { resource: 'ResourceList' }, 'PE Get ResourceList'),
  getProbe('ci-get-deviceinfo', { resource: 'DeviceInfo' }, 'PE Get DeviceInfo (family / model strings: "modwave", and "modwave" / "modwave mkII" / "modwave module"?)'),
  getProbe('ci-get-channellist', { resource: 'ChannelList' }, 'PE Get ChannelList (channel 1-based? bankPC when the Performance is in no slot?)'),
  getProbe('ci-get-programlist', { resource: 'ProgramList', offset: 0, limit: 64 }, 'PE Get ProgramList (the current Set List\'s 64 slots? totalCount; empty slots)'),
  getProbe('ci-get-schema-parameters', { resource: 'JSONSchema', resId: 'parameterListSchema' }, 'PE Get JSONSchema parameterListSchema'),
  getProbe('ci-get-schema-programedit', { resource: 'JSONSchema', resId: 'programEditSchema' }, 'PE Get JSONSchema programEditSchema'),
  getProbe('ci-get-parameterlist', { resource: 'X-ParameterList' }, 'PE Get X-ParameterList (names, controlcc, default 64 for a bipolar knob)'),
  getProbe('ci-get-programedit', { resource: 'X-ProgramEdit' }, 'PE Get X-ProgramEdit (value, displayValue, displayUnit)'),
  { id: 'ci-get-unknown', needs: 'ci', risk: 'none', what: 'PE Get of a resource the modwave has not', expect: '0D 35 status 404', bytes: (o) => [peGetMessage(o.me, o.dev, o.rid ?? 1, { resource: 'X-Unknown' })] },
  { id: 'ci-set-programedit', needs: 'ci', risk: 'none', what: 'PE Set X-ProgramEdit (Mod Knob 1 to the middle)', expect: 'no reply, the knob does not move (Set is refused)', bytes: (o) => [peSetMessage(o.me, o.dev, o.rid ?? 1, { resource: 'X-ProgramEdit', setPartial: true }, { '/currentValues/0/value': 64 })] },
  { id: 'ci-set-channellist', needs: 'ci', risk: 'none', what: 'PE Set ChannelList (the same channel)', expect: 'no reply', bytes: (o) => [peSetMessage(o.me, o.dev, o.rid ?? 1, { resource: 'ChannelList', setPartial: true }, { '/0/channel': o.gch + 1 })] },
  { id: 'ci-subscribe', needs: 'ci', risk: 'none', what: 'Subscription start for the four resources (then turn the Mod Knobs, rename one, pick a slot, change the set list)', expect: '0D 39 subscribeId chlst / pglst / modcc / param; partials {"/currentValues/N/displayValue"} and the X-ParameterList partial form', bytes: (o) => FOLLOWED.map((resource, k) => subscribeMessage(o.me, o.dev, (o.rid ?? 1) + k, { command: 'start', resource })) },
  { id: 'ci-profile-inquiry', needs: 'ci', risk: 'none', what: 'MIDI-CI Profile inquiry (0D 20)', expect: 'no reply (no profiles)', bytes: (o) => [[...ciHead(0x20, o), 0xf7]] },
  { id: 'ci-process-inquiry', needs: 'ci', risk: 'none', what: 'MIDI-CI Process inquiry capabilities (0D 40, CI 1.2)', expect: 'no reply', bytes: (o) => [[...ciHead(0x40, o, 0x02), 0xf7]] },
  { id: 'ci-discovery-128', risk: 'none', what: 'Discovery declaring 128-byte SysEx (the DIN size), then a Get of X-ProgramEdit', expect: 'replies in chunks of at most 128 bytes (as the opsix)', bytes: (o) => [discovery(o.me, 128)] },
  { id: 'ci-invalidate', needs: 'ci', risk: 'none', what: 'Invalidate MUID naming the modwave\'s MUID', expect: 'it takes a new MUID: nothing more to the old one; Discovery gives the new one', bytes: (o) => [[0xf0, 0x7e, 0x7f, 0x0d, 0x7e, CI_VERSION, ...muidBytes(o.me), 0x7f, 0x7f, 0x7f, 0x7f, ...muidBytes(o.dev), 0xf7]] },
  // --- changes something that is not stored (restore given or the Performance reloaded)
  { id: 'master-volume', risk: 'state', what: 'Master volume to half (to 7F, the Global Channel, another channel; 9 bytes)', expect: 'quieter for 7F and the Global Channel, not for another channel or 9 bytes; not stored', bytes: (o) => [[0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x00, 0x40, 0xf7], [0xf0, 0x7f, o.gch, 0x04, 0x01, 0x00, 0x20, 0xf7], [0xf0, 0x7f, o.other, 0x04, 0x01, 0x7f, 0x7f, 0xf7], [0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x7f, 0x7f, 0x00, 0xf7]], restore: () => [[0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x7f, 0x7f, 0xf7]] },
  { id: 'program-change', risk: 'select', what: 'CC 0 = 1, CC 32 = 2, PC 5 on the Global Channel; PC 64; PC 6 on another channel', expect: 'slot A6 (bank ignored); PC 64 and the other channel ignored', bytes: (o) => [cc(o.gch, 0, 1), cc(o.gch, 32, 2), [0xc0 | o.gch, 5], [0xc0 | o.gch, 64], [0xc0 | o.other, 6]] },
  { id: 'scale-select', risk: 'edit', needs: 'Use Global Scale Off (On: it changes the stored global Active Scale)', what: 'CC 9 = 127, then 0', expect: 'the Performance\'s scale 2, then 1', bytes: (o) => [cc(o.gch, 9, 127), cc(o.gch, 9, 0)] },
  { id: 'mod-knobs', risk: 'edit', what: 'CC 24-27 = 0, 64, 127 (with X-ProgramEdit subscribed)', expect: 'the Mod Knobs move (64 = middle); partials with their texts', bytes: (o) => [24, 25, 26, 27].flatMap((n) => [cc(o.gch, n, 0), cc(o.gch, n, 64), cc(o.gch, n, 127)]) },
  { id: 'kaoss-cc', risk: 'sound', what: 'Kaoss CCs ("18-20, 105-110"): touch at the centre, move right, throw up', expect: 'the ball follows, then flies up', bytes: (o) => [...kaossDown(1, o.gch, 0x2000, 0x2000), ...kaossMove(1, o.gch, 0x3000, 0x2000), ...kaossRelease(1, o.gch, 0x3000, 0x2000, 0, 4000)] },
  { id: 'kaoss-sysex', risk: 'sound', needs: 'Kaoss Physics CC Assignment = "18-19 + SysEx" (a stored global setting: set it back to "18-20, 105-110" after)', what: 'CC 18 / 19 to the centre, then a Kaoss SysEx throw', expect: 'the ball held at the centre, then thrown', bytes: (o) => [...kaossDown(5, o.gch, 0x2000, 0x2000), kaossSysex(o.gch, 0x2000, 0x2000, 3000, -3000)] },
  { id: 'channel-filters', risk: 'sound', needs: 'a layer with Use Global MIDI Channel Off on another channel, Rx Damper / Rx Other CCs Off (Performance edits, not saved)', what: 'Notes, CC 1 and CC 64 on that channel and on the Global Channel', expect: 'only the layer on that channel plays; Rx Damper Off drops CC 64; Rx Other CCs Off drops CC 1', bytes: (o) => [cc(o.other, 64, 127), [0x90 | o.other, 60, 100], cc(o.other, 1, 100), [0x80 | o.other, 60, 0], cc(o.other, 64, 0), cc(o.other, 1, 0)] },
]);
/** What the probes leave out, and why. */
export const NOT_PROBED = Object.freeze([
  { bytes: 'F0 7F 7F 04 03 / 04 04', why: 'master fine / coarse tuning write the stored Master Tune and Transpose (the Global page sends them on request)' },
  { bytes: 'F0 42 22 ...', why: 'the factory test page\'s SysEx (loopback test): never sent' },
  { bytes: 'F0 43 ... (DX7 bank)', why: 'no handler on the modwave; on the opsix the same message rewrites 32 programs' },
  { bytes: 'updater', why: 'Trigger Software Update / Source Path are set only over the network API: nothing near it is sent' },
]);
/** What the unit did with each probe (a modwave, OS 2.2.1, over USB, Global Channel 1; 2026-12-16; the link read what
 *  changed: re/korg/modwave/midi/live/probes; the owner's button steps, 2026-12-21: midi/live/buttons, the ball and
 *  the settings read over the link, the level heard). "Nothing": no reply and no change the link shows. */
export const PROBES_FOUND = Object.freeze({
  'identity-7f': 'F0 7E 00 06 02 42 65 01 01 00 02 02 01 00 F7',
  'identity-gch': 'the same reply',
  'identity-other': 'no reply',
  'identity-7-bytes': 'no reply',
  'gm-on': 'nothing',
  'mts-dump-request': 'nothing',
  'mts-note-same': 'nothing',
  'master-balance': 'nothing',
  'system-common': 'nothing',
  'kaoss-sysex-default': 'no reply; the ball not moved (taken only with "18-19 + SysEx")',
  'rpn-bend-range': 'nothing',
  nrpn: 'nothing',
  'active-sensing': 'the notes stop 330 ms after the last FE (4 voices at 100 ms, none at 600 ms); then the mode is off (a note holds without FE)',
  'all-sound-off': 'CC 120 stops the voices at once; CC 123 and 124 release the held notes; CC 121 changes no voice',
  clock: 'Using Ext Clock On and the tempo follows the clock (Clock Source Auto); 2 s after the last F8 Off and the Performance\'s tempo again',
  transport: 'nothing',
  'ci-pe-capabilities': '0D 31: one request at a time',
  'ci-get-resourcelist': 'the six resources (ResourceList above)',
  'ci-get-deviceinfo': 'model "original", modelId [1, 0], versionId [21, 0, 2, 0], version "2.2.1"',
  'ci-get-channellist': 'channel 1-16; bankPC [0, 0, slot] of the Set List slot holding the Performance (left out when none does); links: ProgramList titled with the Set List\'s name',
  'ci-get-programlist': '64 entries {title, bankPC [0, 0, n]}, header totalCount 64; offset / limit taken; past the end: status 200, no data',
  'ci-get-schema-parameters': 'status 200',
  'ci-get-schema-programedit': 'status 200 ("value": "Current Value (Control Change value)", 0-127)',
  'ci-get-parameterlist': '{name, controlcc, default}: default 64 for a bipolar knob, 0 for a unipolar one',
  'ci-get-programedit': '{name, value, displayValue, displayUnit "%"}',
  'ci-get-unknown': 'status 404',
  'ci-set-programedit': 'no reply; the knob did not move',
  'ci-set-channellist': 'no reply',
  'ci-subscribe': 'subscribeId chlst / modcc / param / pglst; a knob change: two partials (displayValue, then value); another Performance: notify chlst, modcc, param; a renamed knob: notify modcc, param; a knob\'s Type: param partials only; a MIDI CC Assign change: modcc partial {"/0/controlcc": 25}, one per CC passed; end: status 200',
  'ci-profile-inquiry': 'no reply',
  'ci-process-inquiry': 'no reply',
  'ci-discovery-128': 'Discovery again from a MUID it knows: Invalidate MUID naming that MUID, no reply. Replies in messages of at most 125 bytes, whatever size is declared',
  'ci-invalidate': 'it takes a new MUID: a Get to the old one goes unanswered; Discovery gives the new one',
  'master-volume': 'heard: half with 7F, a quarter with the Global Channel; another channel and the 9-byte form ignored (still a quarter); full again; the Main Output Volume setting unchanged (10.00): a level of its own, not stored',
  'program-change': 'slot A6 (CC 0 / 32 ignored); PC 64 and another channel ignored; a program change to the slot in use: nothing',
  'scale-select': 'the Performance\'s Scale 2, then 1, with Use Performance Scale On or Off (Use Global Scale Off); the global Scale unchanged. Use Global Scale On: the global Scale (System Preferences) 1, then 0; the Performance\'s unchanged',
  'mod-knobs': 'CC 0 / 64 / 127: -100.0 / 0.0 / +100.0 (bipolar), 0.0 / 50.0 / 100.0 (unipolar); an edit of the Performance',
  'kaoss-cc': 'the ball to X 0.75 with the touch On, then thrown (Y velocity 4000): bouncing; no reply',
  'kaoss-sysex': 'with "18-19 + SysEx" (set on the unit, then back to "18-20, 105-110"): CC 18 / 19 held the ball at the centre, the SysEx threw it (3000 / -3000): bouncing; no reply',
  'channel-filters': 'Layer B on channel 2 (Use Global MIDI Channel Off, MIDI Input Channel 2): a note on the Global Channel plays layer A only, on channel 2 layer B only, on channel 3 neither (the layers\' Gate Leds, the voices); CC 64 held: B\'s voice stays after the note-off with Enable Damper On, ends with it Off. Enable Other Controllers: nothing the link shows (2026-12-21, modwave_live.mjs filters)',
});
