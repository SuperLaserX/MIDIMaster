// Yamaha EX family: the voice common block (236 bytes) as editor parameters, with the parameter change that
// sets each one. Measured on an EX5 (2026-11-30, tools/yamaha/ex5live.py sweep; docs/devices/yamaha-ex5.md
// "Parameter map"): Current Voice / Common TG 40 00 00-40 01 11 sets common byte n for address n (0-59; 60-76 at n + 1, 77-135 at n + 2), the
// bit fields of byte 136 (01 0A-01 10) and byte 137 (01 11); Common Control 50 00 nn sets byte 138 + nn.
// Values are 2 data bytes (7 bits each). The unit clamps each value to the range of the current effect type.
// Not sent as parameter changes (the editor sends the whole voice): the element switches (byte 14: the unit
// then drops every element) and the voice type (byte 59 bits 0-2: ignored).
// Names: the data list's parameter names; value texts, categories, effect types and their parameters: the
// firmware's own screens (yamaha-ex-texts.js; docs/devices/yamaha-ex5.md "Value texts").

import { COMMON, CATEGORIES as FW_CATEGORIES, fwFields, effectParam, effectTypeOptions, EFFECTS, vcDestText, arpText } from './yamaha-ex-texts.js';
import { h } from '../../core/ui/dom.js';
import { readParam, formatParam } from '../../core/model/memmap.js';

export const CATEGORIES = FW_CATEGORIES.slice(0, 23).map(([c]) => c);
export const CATEGORY_NAMES = FW_CATEGORIES.slice(0, 23).map(([, l]) => l);
// Head Library categories (core/mainlib categories.js ids) for each EX category
export const CATEGORY_IDS = ['none', 'ac-piano', 'mallet', 'organ', 'el-guitar', 'bass', 'strings', 'orchestra', 'ac-brass', 'sax', 'flute', 'hard-lead',
  'soft-pad', 'synth-fx', 'ethnic', 'percussion', 'sound-fx', 'drums', 'other-synth', 'vox', 'combination', 'other-synth', 'pulsating'];

const opts = (list) => list.map((l, i) => [i, l]);
const PAN = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
/** The firmware's descriptor number of common byte o (Table 3 address; Table 4 address + 92h). */
export const commonNo = (o) => (o < 60 ? o : o <= 76 ? o + 1 : o <= 135 ? o + 2 : o === 137 ? 0x91 : o <= 232 ? 0x92 + o - 138 : 0x93 + o - 138);
const ARP_TEMPO_CTRL = ['off', 'Knob1', 'Knob2', 'Knob3', 'Knob4', 'Knob5', 'Knob6'];
const SRC = ['PB', 'MW1', 'AT', 'MW2', 'FC', 'BC', 'RB', 'KN1', 'KN2', 'KN3', 'KN4', 'KN5', 'KN6'];
const CONTROLLERS = ['Bend Wheel', 'Modulation Wheel', 'CH After', 'Modulation Wheel 2', 'Foot Controller', 'Breath Controller', 'Ribbon Controller', 'Knob1', 'Knob2', 'Knob3', 'Knob4', 'Knob5', 'Knob6'];
// the control set sources as the editor names them, with the EX5's own abbreviation (its VC pages: PB MW1 AT ...)
export const SOURCE_NAMES = ['Pitch Bend', 'Mod Wheel 1', 'Aftertouch', 'Mod Wheel 2', 'Foot Controller', 'Breath Controller', 'Ribbon', 'Knob 1', 'Knob 2', 'Knob 3', 'Knob 4', 'Knob 5', 'Knob 6'];

/** Common parameter (section 'common'): byte `offset`, parameter change [ah, am, al]. */
function cp(key, label, group, offset, extra = {}) {
  // 40 00 3B and 3C both set byte 59 (insertion type, voice type) and 40 00 4E sets nothing: bytes 60-76 are at
  // address byte + 1, bytes 77-135 at byte + 2 (measured)
  const n = offset < 60 ? offset : offset <= 76 ? offset + 1 : offset + 2;
  const addr = offset < 136 ? [0x40, n >> 7, n & 0x7f] : offset === 137 ? [0x40, 0x01, 0x11] : [0x50, 0x00, offset - 138];
  const own = extra.options || extra.format || extra.control || extra.fw === false;
  const fw = own ? {} : fwFields(COMMON[commonNo(offset)] || [0, 0, 0, null]);
  const { fw: _, ...rest } = extra;
  return { key, label, group, section: 'common', offset, size: 1, min: 0, max: 127, ...fw, pc: { addr, bytes: 2 }, ...rest };
}

/** Raw bytes shown as stored (typed values). */
const raw = (key, label, group, offset, max = 255) => cp(key, label, group, offset, { max, control: 'number', help: 'The value as stored.' });

/** An effect parameter (byte `offset`): its name, range and texts follow the current effect type (the type's
 *  parameter list in the firmware); hidden when the type does not use it. */
function fx(cls, key, label, group, offset) {
  return {
    ...cp(key, label, group, offset, { max: 255, fw: false }),
    dynamic: (d) => {
      const q = d && effectParam(cls, d, offset);
      if (!q) return { hidden: true };
      return { label: q.label, ...fwFields(q.e, { storedMin: Math.min(q.e[0], d[offset]), storedMax: Math.max(q.e[1], d[offset]) }) };
    },
  };
}
/** A 16-bit effect value (high byte at `offset`, low after it, value = high x 256 + low): the unit's H address
 *  also rewrites the low byte (it clamps the whole value), so both halves are sent, high first (measured). */
function pair(cls, key, label, group, offset) {
  const h = cp(key, label, group, offset, { fw: false });
  const l = cp(key, label, group, offset + 1, { fw: false });
  return [{
    ...h, size: 2, min: 0, max: 0xffff, hl: offset, pcL: l.pc,
    dynamic: (d) => {
      const q = d && effectParam(cls, d, offset);
      if (!q) return { hidden: true };
      const v = d[offset] * 256 + d[offset + 1];
      return { label: q.label, ...fwFields(q.e, { storedMin: Math.min(q.e[0], v), storedMax: Math.max(q.e[1], v) }) };
    },
  }];
}
const fxType = (cls, key, label, group, offset, extra = {}) => cp(key, label, group, offset, { options: effectTypeOptions(cls), max: EFFECTS[cls].length - 1, help: 'The parameters below follow the type.', ...extra });

export function commonParams() {
  const P = [];
  for (let i = 0; i < 12; i++) {
    P.push(cp(`name${i + 1}`, `Name character ${i + 1}`, 'Name', i, { min: 32, max: 126, bits: 7, control: 'number', format: (v) => `${String.fromCharCode(v)} (${v})`, help: 'The Name box at the top of the page sets the whole name.' }));
  }
  P.push(cp('category', 'Category', 'Voice', 12, { max: 22, options: CATEGORIES.map((c, i) => [i, `${c} ${CATEGORY_NAMES[i]}`]) }));
  P.push(cp('volume', 'Voice Volume', 'Voice', 13));
  // byte 14 bits 0-3: the element switches, on each element's page (yamaha-ex-awm.js); bits 4-7 below
  // byte 14 bits 0-3: the element switches, shown on each element's page; not a parameter change (the unit then
  // drops every element): the whole voice is sent
  for (let e = 0; e < 4; e++) {
    P.push({ key: `e${e + 1}on`, label: `Element ${e + 1}`, group: 'Element', section: `el${e + 1}`, offset: 14, size: 1, shift: e, bits: 1, min: 0, max: 1,
      options: [[0, 'off'], [1, 'on']], whole: true, help: 'Switches the element on or off: the whole voice is sent.' });
  }
  P.push({ key: 'layerHigh', label: 'Byte 14 bits 4-7', group: 'Voice', section: 'common', offset: 14, size: 1, shift: 4, bits: 4, min: 0, max: 15, control: 'number', readOnly: true, help: 'Always 0 in a normal voice (a drum voice keeps its key count in byte 14).' });
  P.push(cp('velDepth', 'Velocity Sense Depth', 'Voice', 15));
  P.push(cp('velOffset', 'Velocity Sense Offset', 'Voice', 16));
  P.push(cp('revSend', 'Reverb Send Level', 'Effect sends', 17));
  P.push(cp('choSend', 'Chorus Send Level', 'Effect sends', 18));
  P.push(fxType('reverb', 'revType', 'Reverb Type', 'Reverb', 19));
  for (let i = 1; i <= 12; i++) P.push(fx('reverb', `revP${i}`, `Reverb Parameter ${i}`, 'Reverb', 19 + i));
  P.push(...pair('reverb', 'revP13', 'Reverb Parameter 13', 'Reverb', 32), ...pair('reverb', 'revP14', 'Reverb Parameter 14', 'Reverb', 34));
  P.push(cp('revReturn', 'Reverb Return', 'Reverb', 36), cp('revPan', 'Reverb PAN', 'Reverb', 37, { format: PAN }));
  P.push({ ...raw('res38', 'Byte 38 (reserve)', 'Reverb', 38, 127), readOnly: true, help: 'Its parameter change (40 00 26) sets nothing: shown as stored.' });
  P.push(fxType('chorus', 'choType', 'Chorus Type', 'Chorus', 39));
  for (let i = 1; i <= 4; i++) P.push(...pair('chorus', `choP${i}`, `Chorus Parameter ${i}`, 'Chorus', 38 + 2 * i));
  for (let i = 5; i <= 12; i++) P.push(fx('chorus', `choP${i}`, `Chorus Parameter ${i}`, 'Chorus', 43 + i));
  P.push(cp('choReturn', 'Chorus Return', 'Chorus', 56), cp('choPan', 'Chorus PAN', 'Chorus', 57, { format: PAN }), cp('choToRev', 'Send Chorus to Reverb', 'Chorus', 58));
  P.push(cp('insType', 'Ins Type', 'Insertion', 59, { shift: 3, bits: 2, max: 2, options: opts(['Type1', 'Type2', 'Type3']) }));
  P.push({ key: 'voiceType', label: 'Voice Type', group: 'Voice', section: 'common', offset: 59, size: 1, bits: 3, min: 0, max: 6, options: opts(['AWM', 'VL', 'FDSP', 'AN-poly', 'AN-layer', 'AN+FDSP', 'Drum']), readOnly: true });
  P.push(fxType('insS', 'insSType', 'Insertion-S Type', 'Insertion', 60));
  for (let i = 1; i <= 15; i++) P.push(fx('insS', `insSP${i}`, `Insertion-S Parameter ${i}`, 'Insertion', 60 + i));
  P.push(cp('fdspPan', 'FDSP PAN', 'FDSP', 76, { format: PAN }));
  P.push(fxType('insL', 'insLType', 'Insertion-L Type', 'Insertion', 77));
  for (let i = 1; i <= 16; i++) P.push(...pair('insL', `insLP${i}`, `Insertion-L Parameter ${i}`, 'Insertion', 76 + 2 * i));
  P.push(cp('arpTempoCtrl', 'Arpeggiator Tempo Control', 'Arpeggio', 110, { max: 6, options: opts(ARP_TEMPO_CTRL) }));
  // bytes 111 / 112 (Table 3 40 00 71 / 72, "reserve" in the data list): the firmware has descriptors for them (0-127
  // initial 100; a pan L64-R63 initial 64) but no edit page shows them (no page item 1071 / 1072): kept as stored
  P.push({ ...cp('res111', 'Byte 111 (reserve, level 0-127)', 'Arpeggio', 111), readOnly: true, help: 'No EX5 page shows it (the firmware has a 0-127 level descriptor for it, initial 100). Kept as stored.' });
  P.push({ ...cp('res112', 'Byte 112 (reserve, pan)', 'Arpeggio', 112), readOnly: true, help: 'No EX5 page shows it (the firmware has a pan descriptor for it, initial C). Kept as stored.' });
  P.push(cp('insToRev', 'Insertion To Reverb Send Level', 'Insertion', 113), cp('insToCho', 'Insertion To Chorus Send Level', 'Insertion', 114));
  // byte 115: the data list's "Insertion Large / Insertion Small / FDSP Type" (one parameter change for the byte):
  // bits 0-5 the FDSP type (10 types), bits 6-7 set in factory voices (kept as stored)
  const fdspOpts = [];
  for (const hi of [0, 1, 2, 3]) EFFECTS.fdsp.forEach((r, t) => fdspOpts.push([hi * 64 + t, hi ? `${r.name} (bits 6-7 = ${hi})` : r.name]));
  P.push(cp('insConnect', 'FDSP Type', 'FDSP', 115, { max: 255, options: fdspOpts, help: 'Bits 0-5: the FDSP type. Bits 6-7 (Insertion Large / Small in the data list) are kept as stored.' }));
  for (let i = 1; i <= 20; i++) P.push(fx('fdsp', `fdspP${i}`, `FDSP Parameter ${i}`, 'FDSP', 115 + i));
  // byte 136: 40 01 0A-01 10
  const b136 = (key, label, shift, bits, al, options) => ({ key, label, group: 'Play mode', section: 'common', offset: 136, size: 1, shift, bits, min: 0, max: (1 << bits) - 1, options, pc: { addr: [0x40, 0x01, al], bytes: 2 } });
  P.push(b136('assignMode', 'Assign Mode', 7, 1, 0x0a, opts(['Single', 'Multi'])));
  P.push({ ...b136('anvlAssign', 'AN/VL Assign Mode', 5, 2, 0x0b, opts(['Last', 'Top', 'Bottom'])), max: 2 });
  P.push(b136('awmMono', 'AWM Mono/Poly', 4, 1, 0x0c, opts(['Mono', 'Poly'])));
  P.push(b136('anvlMono', 'AN/VL Mono/Poly', 3, 1, 0x0d, opts(['Mono', 'Poly'])));
  // bit 2 (40 01 0E, "reserve" in the data list): the firmware's descriptor 108Eh shows it as mlti / sngl (the
  // stored value inverted); no edit page shows it
  P.push({ ...b136('b136r', 'Byte 136 bit 2 (reserve)', 2, 1, 0x0e, opts(['mlti', 'sngl'])), help: 'Not on any EX5 page; its firmware descriptor shows mlti / sngl.' });
  P.push(b136('portMode', 'Portamento Mode', 1, 1, 0x0f, opts(['Fingered', 'Fulltime'])));
  P.push(b136('portSw', 'Portamento Switch', 0, 1, 0x10, opts(['off', 'on'])));
  P.push(cp('portTime', 'Portamento Time', 'Play mode', 137));
  // control block: 50 00 00-62 = bytes 138-236
  // the controllers' switches to the 16 voice control sets (Src Sw on the VC pages 258A50ff: page item ids
  // 1092-17AB carry the bit number in bits 8-11): the low byte (139, 141...) bits 0-7 = sets 1-8, the high byte
  // (138, 140...) bits 0-7 = sets 9-16. A parameter change 50 00 nn carries the whole byte (0-255, measured)
  CONTROLLERS.forEach((c, i) => {
    for (let b = 0; b < 16; b++) {
      const offset = b < 8 ? 139 + 2 * i : 138 + 2 * i;
      P.push({ key: `asw${i}_${b + 1}`, label: `VC${b + 1} ${SOURCE_NAMES[i]} (${SRC[i]})`, group: `VC${b + 1}`, section: 'common', offset, size: 1, shift: b & 7, bits: 1, min: 0, max: 1,
        options: opts(['off', 'on']), pc: { addr: [0x50, 0x00, offset - 138], bytes: 2 }, byteSend: true,
        help: `Src Sw ${SRC[i]} on the VC${b + 1} page: on, ${SOURCE_NAMES[i]} moves this control set's destination.` });
    }
  });
  for (let i = 0; i < 16; i++) {
    P.push(cp(`vc${i + 1}Depth`, `VC${i + 1} Control Depth`, `VC${i + 1}`, 164 + i));
    P.push({ ...cp(`vc${i + 1}Dest`, `VC${i + 1} Destination`, `VC${i + 1}`, 180 + i, { max: 255, fw: false, format: (v) => String(v) }),
      dynamic: (d) => (d ? { options: [...Array.from({ length: 0x92 }, (_, v) => [v, vcDestText(d, v)]), [255, vcDestText(d, 255)]], format: (v) => vcDestText(d, v) } : {}) });
    // Elem Sw 1-4 (bits 0-3; page item ids 10CC-13DB). Factory voices also set bits 4-7, which no page shows and
    // which the parameter change (0-15) clears: a change sends the whole voice
    for (let e = 0; e < 4; e++) {
      P.push({ key: `vc${i + 1}Elem${e + 1}`, label: `VC${i + 1} Element ${e + 1}`, group: `VC${i + 1}`, section: 'common', offset: 196 + i, size: 1, shift: e, bits: 1, min: 0, max: 1,
        options: opts(['off', 'on']), whole: true, help: 'Whether the control set acts on this element. The whole voice is sent.' });
    }
    P.push({ key: `vc${i + 1}ElemHigh`, label: `VC${i + 1} element byte bits 4-7`, group: `VC${i + 1}`, section: 'common', offset: 196 + i, size: 1, shift: 4, bits: 4, min: 0, max: 15,
      control: 'number', readOnly: true, help: 'Set in many factory voices; no EX5 page shows these bits (the VC page draws Elem Sw 1-4 = bits 0-3) and a parameter change clears them. Kept as stored.' });
  }
  P.push(cp('pbUp', 'Pitch Bend Upper Depth', 'Play mode', 212, { min: 0x10, max: 0x58, format: (v) => `${v - 64 > 0 ? '+' : ''}${v - 64}` }));
  P.push(cp('pbDown', 'Pitch Bend Lower Depth', 'Play mode', 213, { min: 0x10, max: 0x58, format: (v) => `${v - 64 > 0 ? '+' : ''}${v - 64}` }));
  for (let k = 0; k < 6; k++) {
    // the knob's position (0-127) stored with the voice; 128 in factory voices: none stored (the firmware page draws
    // the position as a graphic and nothing for 128). Not a controller number: what the knob changes is set in the
    // control sets whose sources include it
    const kn = { max: 128, format: (v) => (v >= 128 ? 'none' : String(v)), help: 'The knob position stored with the voice (none: not stored). What the knob changes is set in the control sets (VC1-16) that have it as a source.' };
    P.push(cp(`knob${k + 1}s1`, `Knob ${k + 1} Scene 1`, 'Knobs', 214 + 3 * k, kn), cp(`knob${k + 1}s2`, `Knob ${k + 1} Scene 2`, 'Knobs', 215 + 3 * k, kn), cp(`knob${k + 1}init`, `Knob ${k + 1} Initial`, 'Knobs', 216 + 3 * k, kn));
  }
  // byte 232: 50 00 5E (bit 7) and 5F (bits 0-6); 233-235: 50 00 60-62
  const arp = (al) => ({ addr: [0x50, 0x00, al], bytes: 2 });
  P.push(cp('arpOn', 'Arpeggiator On', 'Arpeggio', 232, { shift: 7, bits: 1, max: 1, options: opts(['off', 'on']), pc: arp(0x5e) }));
  P.push(cp('arpType', 'Arpeggiator Type', 'Arpeggio', 232, { bits: 7, max: 99, options: Array.from({ length: 100 }, (_, v) => [v, arpText(v)]), pc: arp(0x5f) }));
  P.push(cp('arpLow', 'Arpeggiator Note Limit Low', 'Arpeggio', 233, { pc: arp(0x60) }), cp('arpHigh', 'Arpeggiator Note Limit High', 'Arpeggio', 234, { pc: arp(0x61) }));
  P.push(cp('arpTempo', 'Arpeggiator Tempo', 'Arpeggio', 235, { max: 220, control: 'number', pc: arp(0x62) }));
  return coverBytes(P, 0, 236, 'common', (o) => `Common byte ${o}`);
}

/**
 * Every bit of every byte belongs to one parameter: a 7-bit value's unused top bit joins its field (the unit
 * clears such bits on receipt, so writing the whole byte matches it); other bits no parameter change reaches are
 * shown read only, named by their place (a later stage names them from the firmware).
 */
export function coverBytes(P, base, length, section, where) {
  for (let o = base; o < base + length; o++) {
    const here = P.filter((p) => p.offset === o && (p.size || 1) === 1 && !p.virtual);
    if (P.some((p) => (p.size || 1) > 1 && !p.virtual && o >= p.offset && o < p.offset + p.size)) continue;
    let used = 0;
    for (const p of here) used |= (((1 << (p.bits || 8)) - 1) << (p.shift || 0)) & 0xff;
    if (used === 0xff) continue;
    const top = here.filter((p) => !p.readOnly).sort((a, b) => (b.shift || 0) - (a.shift || 0))[0];
    const free = 0xff & ~used;
    // only bit 7 free above a 7-bit field: its unused top bit (a parameter change writes the whole byte, the unit
    // clears the bit). Other free bits are shown read only (factory voices use some of them).
    if (top && free === 0x80 && (top.shift || 0) + top.bits === 7) {
      top.bits = 8 - (top.shift || 0);
      continue;
    }
    for (let s = 0; s < 8;) {
      if (!((free >> s) & 1)) { s++; continue; }
      let n = 0;
      while (s + n < 8 && (free >> (s + n)) & 1) n++;
      P.push({ key: `${section}_b${o - base}_${s}`, label: `${where(o)} bits ${s}-${s + n - 1}`, group: 'Other bits', section, offset: o, size: 1, shift: s, bits: n, min: 0, max: (1 << n) - 1, control: 'number', readOnly: true, help: 'Not set by any documented parameter change: shown as stored.' });
      s += n;
    }
  }
  return P;
}

// ---------------------------------------------------------------- control sets and knobs, as the editor shows them
// The user, 2026-12-02: "add some labelling to VC1-VC16 ... It's unclear what they do. Same with the Knobs section".
// Each VC card: a summary line (what moves what), then rows Sources / Destination / Elements; the Knobs card: one row per
// knob (Initial, Scene 1, Scene 2) and which control sets each knob drives.

/** The sources (indexes of SOURCE_NAMES) switched on in control set n (0-15). */
export const vcSources = (d, n) => SRC.map((_, i) => i).filter((i) => (d[n < 8 ? 139 + 2 * i : 138 + 2 * i] >> (n & 7)) & 1);
/** The elements (1-4) control set n (0-15) acts on. */
export const vcElements = (d, n) => [0, 1, 2, 3].filter((e) => (d[196 + n] >> e) & 1).map((e) => e + 1);

/** "Mod Wheel 1, Knob 1 -> Cutoff, depth +32, on elements 1 2", or why the set does nothing. */
export function vcSummary(d, n, byKey) {
  const src = vcSources(d, n).map((i) => SOURCE_NAMES[i]);
  if (!src.length) return 'Not used: no source is switched on.';
  const depthP = byKey.get(`vc${n + 1}Depth`);
  const depth = depthP ? formatParam(depthP, readParam(d, depthP)) : String(d[164 + n]);
  const els = vcElements(d, n);
  return `${src.join(', ')} → ${vcDestText(d, d[180 + n])}, depth ${depth}${els.length ? `, on element${els.length > 1 ? 's' : ''} ${els.join(' ')}` : ', on no element'}`;
}

/** obj.layout for a voice: every group in order, the VC and Knobs cards in labelled rows. */
export function commonLayout(params) {
  return [...new Set(params.map((p) => p.group))].map((group) => {
    const m = /^VC(\d+)$/.exec(group);
    if (m) {
      const n = Number(m[1]);
      return {
        group, rows: [
          { label: 'Sources', keys: SRC.map((_, i) => `asw${i}_${n}`) },
          { label: 'Destination', keys: [`vc${n}Dest`, `vc${n}Depth`] },
          { label: 'Elements', keys: [1, 2, 3, 4].map((e) => `vc${n}Elem${e}`).concat(`vc${n}ElemHigh`) },
        ],
      };
    }
    if (group === 'Knobs') return { group, rows: [1, 2, 3, 4, 5, 6].map((k) => ({ label: `Knob ${k}`, keys: [`knob${k}init`, `knob${k}s1`, `knob${k}s2`] })) };
    return { group };
  });
}

/** obj.groupInfo for a voice: the VC cards and the Knobs card explained, with a summary that follows every change. */
export function commonGroupInfo(params) {
  const byKey = new Map(params.map((p) => [p.key, p]));
  const info = {};
  for (let n = 0; n < 16; n++) {
    info[`VC${n + 1}`] = {
      note: `Control set ${n + 1} (the EX5 VC${n + 1} page): the sources switched on move the destination by the depth, on the elements switched on.`,
      draw: ({ data }) => h('div.small.vc-summary', vcSummary(data, n, byKey)),
    };
  }
  info.Knobs = {
    note: 'The position of each panel knob stored with the voice: Initial when the voice is selected, Scene 1 and 2 with the SCENE buttons (none: not stored). These are positions, not controller numbers: what a knob changes is set in the control sets (VC1-16) that have it as a source.',
    draw: ({ data }) => h('div.small.vc-summary', [0, 1, 2, 3, 4, 5].map((k) => {
      const sets = Array.from({ length: 16 }, (_, n) => n).filter((n) => vcSources(data, n).includes(7 + k));
      return h('div', `Knob ${k + 1}: ${sets.length ? sets.map((n) => `VC${n + 1} ${vcDestText(data, data[180 + n])}`).join(', ') : 'drives no control set'}`);
    })),
  };
  return info;
}
