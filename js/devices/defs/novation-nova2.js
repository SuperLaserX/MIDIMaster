// Novation Nova II Keyboard: MIDI implementation from its Keyboard OS 2 image (n2kos2.mid from
// Novation, decoded with tools/novation/os_mid.py; "NOVATION S2 NOVA 4OCT KBD"). The SuperNova II
// definition serves it (novation-supernova2.js answers with model byte 23 for this device): the
// receiver (1F1EE) has the SuperNova II OS 2.0 length table word for word (5C452, types 00-22), the
// controller map (5C498) and every CC, NRPN, packed-NRPN and NRPN 120/122 setter are the SuperNova II
// Keyboard OS 2.0's, except the digital I/O option card settings (NRPN 122 MSB 49-57: no handlers) and
// a few Keyboard-only NRPN 120/122 numbers. What differs is the size: the menus offer program banks
// A-D, drum maps a-d, performance banks A-B, user patterns U-V, 6 performance parts (outputs 1 & 2
// to 5 & 6), unison of 2-6 voices. Novation published no Nova II rack/desktop OS. Not checked on a
// unit; validated in an emulator of its OS (tools/novation/h8/check_editor.mjs nova2). See docs/devices/novation-nova2.md.

import SN2def, * as SN2 from './novation-supernova2.js';
import { named } from '../../core/model/memmap.js';

const PARTS = 6;
/** Option names for banks, parts and patterns the Nova II does not have (its menus' lists). */
const MISSING = /Prog(ram)? bank [E-H]|progs to bank [E-H]|Perf(ormance)? bank [CD]|perfs to bank [CD]|Drum map [e-h]|Dmap [e-h]|\(W\)|bank W|^W$|^Part [78]$|^7 & 8$|^[78] voice$/;
const trim = (options) => options.filter(([, n]) => !MISSING.test(String(n)));
const DROP_GROUPS = new Set(['Digital I/O option']);
const partOf = (p) => { const m = /^part(\d)$/.exec(p.section); return m ? Number(m[1]) : -1; };

function adapt(p) {
  if (DROP_GROUPS.has(p.group)) return null;
  const q = { ...p };
  if (q.options) q.options = trim(q.options);
  if (partOf(q) >= PARTS) Object.assign(q, { readOnly: true, help: 'The Nova II has 6 parts; kept so a backup restores exactly' });
  // 6 External Parts: its NRPN 120 table (11E7C) has MSB 16+8k+n for parts n = 0-5 only, in all 12 field groups
  if (/^Ext [78] /.test(q.label)) Object.assign(q, { readOnly: true, help: 'The Nova II has 6 External Parts; kept so a backup restores exactly' });
  // its 4-octave keyboard: menu "Keyboard octave" 61-68 (-3..+4, record 66234), no receive limit (1E 9)
  if (q.label === 'Keyboard octave') q.options = named(['-3', '-2', '-1', '0', '+1', '+2', '+3', '+4'], 61);
  // its receiver changes Current part 7 or 8 to part 1 (checked in the emulated Keyboard OS 2)
  if (q.label === 'Current part') q.options = q.options.slice(0, PARTS);
  // its program fix-up turns Env 1 (2) into Env 2, as the Nova's does (1689A there): the panel selects Env 2 or 3
  if (q.label === 'Selected envelope') Object.assign(q, { options: q.options.slice(0, 2), help: 'Env 2 or Env 3: the Nova II changes Env 1 (value 2) to Env 2 when a program arrives' });
  // message 0A: its receiver takes the pattern number only when it changes between mono (000-063) and poly (064-127);
  // otherwise the edit buffer keeps its own number and takes the steps (checked in the emulated Keyboard OS 2)
  if (q.label === 'Pattern number') q.help = '000-063 mono, 064-127 poly. The Nova II takes a new number only when it changes between mono and poly; otherwise it keeps its own number and takes the steps';
  return q;
}
const BANKS = { program: [...SN2.PROG_BANKS.slice(0, 4), ...SN2.DRUM_BANKS.slice(0, 4)], performance: SN2.PERF_BANKS.slice(0, 2), pattern: [[15, 'User bank U'], [16, 'User bank V'], ...SN2.PATTERN_PRESET_BANKS] };

const objects = SN2def.objects.map((o) => {
  const out = { ...o, params: o.params.map(adapt).filter(Boolean) };
  delete out.target; // no Rack/Keyboard choice: the Nova II is a keyboard
  if (o.slots) out.slots = { ...o.slots, banks: BANKS[o.key] ?? o.slots.banks };
  if (o.multi) out.multi = { ...o.multi, count: PARTS };
  if (o.key === 'program') {
    out.toCommon = (d) => { const c = o.toCommon(d); c.extra.model = SN2.NOVA2_ID; return c; };
    if (o.sendAll) out.sendAll = { ...o.sendAll, label: 'Send to Nova II' };
  }
  if (o.key === 'performance') {
    out.toCommon = (d) => { const c = o.toCommon(d); c.extra.model = SN2.NOVA2_ID; return c; };
    if (o.sendAll) out.sendAll = { ...o.sendAll, label: 'Send to Nova II' };
    delete out.emptySection;
  }
  return out;
});
const keep = new Set([...BANKS.program, ...BANKS.performance].map(([, l]) => l));

export default {
  ...SN2def,
  coverage: 'Edits the Nova II Keyboard\'s programs, drum maps, performances (6 parts, vocoder, External Parts), arpeggio patterns and global settings. It is the SuperNova II editor with the Nova II\'s own banks, parts and lists, built from its system software (Keyboard OS 2) and checked against it in an emulator; not checked on a Nova II.',
  sysex: { ...SN2def.sysex, model: 0x23 },
  objects,
  requests: SN2def.requests.filter((r) => !/^(Prog bank|Drum map|Perf bank) /.test(r.label) || [...keep].some((l) => r.label.startsWith(`${l} `))),
};
export const _test = { objects, MISSING };
