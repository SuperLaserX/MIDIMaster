// The editor of Roland's SPD-20 and SPD-11: pages, translator, demo unit. Settings: roland-spd-total-model.js; reading, changes in place, storing and the
// library: roland-td-early.js, made for the TD-5, whose messages these units share.
import { tdEditor, soundTable, upTo } from './roland-td-early.js';
import { tdTranslate } from './roland-td-early-translate.js';
import { clamp, nearestName } from './translate-helpers.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { fromBase64 } from '../../core/mainlib/format.js';

const CHANNEL = 9; // the basic channel is the device number as well
const COLUMNS = [['group', 'Group'], ['0', 'Instrument'], ['2', 'Level'], ['3', 'Pitch'], ['4', 'Decay'], ['5', 'Pan'], ['7', 'Effect'], ['9', 'Note']];

/** P: a unit of spdModel; more: what its definition says of its own. */
export function spdUnit(P, { id, sister, unitSetup, midiNotes, coverage, systemNote }) {
  const { M, SOUNDS, name: UNIT } = P, dev = (ctx) => (ctx?.channel ?? CHANNEL) & 15;
  const U = tdEditor({ M, dev, WHERE: { patch: (n) => `Patch ${n + 1}` } });

  const T = tdTranslate({
    id, what: 'patch', size: M.objects.patch.size, first: P.firstPatch, names: P.names, forNote: P.forNote, nameOf: () => `${UNIT} patch`,
    places: SOUNDS.map((s) => ({ label: s.label, note: (d) => d[s.at + 9] })),
    byNote: Object.fromEntries(P.FIRST_NOTES.map((n, i) => [n, i])), spare: upTo(32), reverb: (d) => (d[2] && P.isReverb(d[3]) ? d[5] / 15 : null),
    get: (d, i) => { const { at } = SOUNDS[i], n = P.instAt(d, at), pan = d[at + 5]; return { inst: n >= P.OFF || d[at + 10] ? null : n, level: d[at + 2] / 15, pan: pan < 15 ? (pan - 7) / 7 : 0, send: d[at + 7] / 15 }; },
    set: (d, i, x) => {
      const { at } = SOUNDS[i]; P.putInst(d, at, x.inst); d.set([24, 0], at + 3); d[at + 9] = x.note; d[at + 10] = 0;
      if (x.level !== undefined) d[at + 2] = clamp(x.level * 15, 0, 15);
      if (x.pan !== undefined) d[at + 5] = clamp(7 + x.pan * 7, 0, 14);
      if (x.send !== undefined) d[at + 7] = clamp(x.send * 15, 0, 15);
    },
    off: (d, i) => P.putInst(d, SOUNDS[i].at, P.OFF),
  });
  /** With Layer ON, bank B does not answer to notes: a sound from elsewhere needs all 32 places. */
  const fromCommon = (c, base) => {
    const theirs = c?.extra?.family === sister.id && c.extra.what === 'patch' ? fromBase64(c.extra.data) : null;
    if (theirs?.length === sister.size) {
      const { data, near } = sister.convert(theirs, (n) => nearestName(n, P.names), P.forNote), report = emptyReport(); report.mapped.push('the whole patch, each instrument under its number here');
      if (near) report.approximated.push(`${near} instrument(s) that the ${UNIT} does not have, by the nearest name: listen and choose`);
      return { data, report };
    }
    const own = c?.extra?.family === id; return T.fromCommon(c, own || !base ? base : Uint8Array.from(base, (v, i) => (i === 1 ? 0 : v)));
  };

  const patch = U.memoryObject('patch', {
    label: 'Patches', slotLabel: (_b, i) => String(i + 1), recall: (_b, i, ctx) => [0xc0 | dev(ctx), i],
    note: () => `Edit reads a patch. The ${UNIT} has no edit buffer: changes go into that patch at once. It keeps no names.`,
  }, {
    page: 'Patch', icon: '▦', label: 'Patch', cols: 3, init: P.firstPatch, params: P.PATCH_PARAMS, name: () => '',
    sections: [{ key: 'pads', label: 'Pads' }, { key: 'patch', label: 'Patch' }, ...upTo(8).map((i) => ({ key: `p${i}`, label: `Pad ${i + 1}` })), ...upTo(4).map((i) => ({ key: `x${i}`, label: `Ext ${i + 1}` }))],
    kit: soundTable(SOUNDS, (d, s) => P.I.name(P.instAt(d, s.at)), COLUMNS, P.soundParam),
    groupInfo: Object.fromEntries(SOUNDS.flatMap((s) => [[s.label, { envelope: false }], [`${s.label}: MIDI`, { envelope: false }]])),
    category: () => 'none', patchKinds: ['rhythm'], toCommon: T.toCommon, fromCommon,
  });
  const system = U.setupObject({ page: 'System', icon: '⚙', label: 'System', init: P.firstSystem, params: P.SYSTEM_PARAMS, sections: [{ key: 'x', label: 'System' }], note: systemNote }, 'system');

  const steps = (more) => [U.step('system', 0, { seconds: 1 }), U.step('chain', 0, { seconds: 1 }), ...upTo(P.patches).map((i) => U.step('patch', i, { seconds: 5, ...more }))];
  function simulate() {
    const own = { patch: upTo(P.patches).map((i) => { const d = P.firstPatch(); d[3] = i % 25; SOUNDS.forEach((s, k) => { if (k % 4 === i % 4) P.putInst(d, s.at, (P.instAt(d, s.at) + 3 * i) % P.OFF); }); return d; }), system: [P.firstSystem()], chain: [new Uint8Array(M.objects.chain.size)] };
    return U.simulator({ own, device: CHANNEL, short: (b, st) => { if (b[0] === (0xc0 | CHANNEL) && b[1] < P.patches) st.kit = b[1]; } });
  }
  // a dump from the panel in another layout than the address map: kept and sent back as it came
  const other = { test: (body) => M.parse(M.message(0, 0x12, [...body])) === null, end: () => true, label: 'dump from its panel' };
  const def = {
    simulate, fromDocs: true, coverage,
    sysex: { manufacturer: [0x41], model: M.model, deviceIdDefault: CHANNEL }, deviceId: false, defaultChannel: CHANNEL, identity: false,
    gapAfter: (raw) => (!M.isOwn(raw) || M.isRequest(raw) ? 0 : 40), // the manual: more than 20 ms between two messages
    unitSetup, ...U.library(other), requests: steps(), fullDump: steps({ entry: 'Patches' }), objects: [patch, system], midiNotes,
  };
  return { def, U };
}
