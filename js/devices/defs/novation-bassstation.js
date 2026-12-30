// Novation Bass Station (keyboard, 1993). Built from the form in which the Bass Station Rack takes and sends the programs of the keyboard; the
// keyboard's own program was not available, so what it does with a received program is not known. docs/devices/novation-bassstation.md.
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { G } from './novation-bassstationrack-data.js';
import { FAMILY as RACK, programToCommon, programFromCommon } from './novation-bassstationrack-translate.js';
import * as P from './novation-bassstation-data.js';

const FAMILY = 'novation-bass-station-keyboard', u8 = (b) => Uint8Array.from(b);
const env = (n, note) => ({ ...(note ? { note } : {}), envelope: { keys: Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((k) => [k, `${k}${n}`])) } });
const HOW = 'Start the dump on the keyboard: its manual was not available here.';

function toCommon(d) { const c = programToCommon(P.toRack(d)); return { ...c, extra: { family: FAMILY, program: toBase64(d), match: hashBytes(d) } }; }
function fromCommon(c, base) {
  const mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === P.PROGRAM) { const r = emptyReport(); r.mapped.push('the whole program (the same settings)'); return { data: u8(mine), report: r }; }
  const { data, report } = programFromCommon(c, P.toRack(base ?? P.initProgram())), lost = [];
  if (data[0x21] & 0x40) lost.push('oscillator sync'); if (data[0x1f]) lost.push('MIDI clock of the LFO');
  if (c?.extra?.family === RACK) { if (data[0x1b] || data[0x1c] || data[0x1d]) lost.push('aftertouch and breath'); if (data[3] < 0x53) lost.push('the external input'); report.mapped = ['the program of the Rack']; }
  report.mapped = report.mapped.filter((x) => x !== 'oscillator sync'); report.dropped.push(...lost); return { data: P.fromRack(data), report: tidy(report) };
}

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: P.PROGRAM, init: P.initProgram, params: P.PARAMS, cols: 4, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false,
  layout: [G.osc, G.mod1, G.mod2, G.filter, G.env1, G.env2, G.lfo, G.play, G.wheel].map((group) => ({ group })),
  groupInfo: { [G.env1]: env(1), [G.env2]: env(2, 'Moves the filter, and what is set to Envelope 2.'), [G.mod1]: { envelope: false }, [G.mod2]: { envelope: false } },
  note: () => 'Changes stay here until you send the program. A program sent by the keyboard opens here.',
  sendAll: { label: 'Send to the keyboard', title: 'Sends this program', question: () => 'It is not proven where the keyboard puts a received program: it can replace the one that is selected. Save the programs of the keyboard first.', build: (d) => [P.single(d)] },
  receive: (raw) => { const m = P.parse(raw); return m?.kind === 'program' && m.whole ? m.programs[0] : null; },
  toSyx: (d) => P.single(d), fromSyx: (msgs) => { for (const raw of msgs) { const p = P.parse(raw)?.programs[0]; if (p) return p; } return null; },
  generator: { exclude: ['source'], parts: [{ key: 'osc', label: 'Oscillators', groups: [G.osc, G.mod1, G.mod2] }, { key: 'filter', label: 'Filter', groups: [G.filter, G.env2] }, { key: 'env', label: 'Loudness', groups: [G.env1] }, { key: 'lfo', label: 'LFO', groups: [G.lfo] }, { key: 'play', label: 'Playing', groups: [G.play, G.wheel] }] },
  toCommon, fromCommon,
};

export default {
  coverage: 'Edits every setting of a program and sends it whole. Opens programs and banks of 7 that the keyboard sends. From the form the Bass Station Rack uses for the keyboard; not checked on a keyboard.',
  sysex: { manufacturer: [0, 0x20, 0x29] }, deviceId: false, identity: false, gapAfter: (b) => (P.parse(b) ? 1700 : 0),
  midiNotes: ['The keyboard has no names, and no request is known. Start its dumps on the keyboard.', 'The Bass Station Rack also takes these programs. A bank of 7 replaces its programs 40 to 46.'],
  panelDump: { text: HOW, quiet: 1500, expect: 1 },
  recognise: (raw) => P.parse(raw) !== null, isOwn: (raw) => P.parse(raw) !== null, isRequest: () => false,
  describe: (raw) => { const m = P.parse(raw); return m ? `Bass Station ${m.kind === 'bank' ? 'keyboard, 7 programs' : 'keyboard program'}${m.whole ? '' : ', damaged'}` : null; },
  libraryItems: (msgs) => msgs.flatMap((raw, k) => {
    const m = P.parse(raw); if (!m?.whole) return []; if (m.kind === 'program') return [{ key: `m${k}`, label: 'Program', name: '', object: 'program', data: m.programs[0], msgs: [u8(raw)] }];
    return [{ key: `m${k}`, label: 'All 7 programs', name: '', object: null, msgs: [u8(raw)] }, ...m.programs.map((d, i) => ({ key: `m${k}s${i}`, label: `Program ${i + 1}`, name: '', object: 'program', data: d, msgs: [] }))];
  }),
  skipOnSend: (raw) => { const m = P.parse(raw); return m && !m.whole ? 'damaged message' : null; },
  sendQuestion: (msgs) => (msgs.some((raw) => P.parse(raw)?.kind === 'bank') ? { title: 'Replace programs', text: 'This replaces all 7 programs in the keyboard.', ok: 'Replace' } : null),
  objects: [program],
};
