// Roland JS-30 Sampling Workstation (1994): zones, samples, the settings of the unit and the sounds themselves (WAV files, by the MIDI Sample Dump Standard).
// Built from its MIDI implementation and its owner's manual alone (roland-js30-model.js, docs/devices/roland-js-30.md); nothing ran in an emulator or on hardware.
// Reading, live changes and the library: roland-td-early.js.
import * as P from './roland-js30-model.js';
import { soundObject, simulateDumps, firstSound } from './roland-js30-sound.js';
import { tdEditor, upTo } from './roland-td-early.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, paramIO, clamp, tidy } from './translate-helpers.js';

const { M, EACH, COUNT, nib } = P, N = 'JS-30', FAMILY = 'roland-js30', dev = (ctx) => (ctx?.deviceId ?? 0) & 31;
const U = tdEditor({ M, dev, WHERE: { zone: (n) => `zone ${P.zoneNo(n)}`, sample: (n) => `sample ${P.sampleNo(n)}` } }), { stateOf } = U;
const banks = [[0, 'Factory'], [1, 'User']], at = (b, i) => EACH * Number(b) + i;
const S = soundObject({ U: { ...U, M }, dev });

// ---------------------------------------------------------------- to and from other units
const unit = (v) => v / 127, IO = paramIO(P.ZONE_PARAMS);
const zoneCommon = {
  toCommon: (d) => ({
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly', ...(nib(d, 34) && nib(d, 34) < 25 ? { bendUp: nib(d, 34), bendDown: nib(d, 34) } : {}) }, osc: [{ wave: 'sample:roland-js30', coarse: IO.get(d, 'shift'), fine: 0 }], mix: { balance: -1 },
    filter: { type: 'lpf', cutoff: 1, resonance: 0, envDepth: 0 }, amp: { level: unit(nib(d, 2)), env: { attack: unit(nib(d, 24)), decay: unit(nib(d, 26)), sustain: unit(nib(d, 22)), release: unit(nib(d, 30)) } },
    extra: { family: FAMILY, zone: toBase64(d), match: hashBytes(d) },
  }),
  fromCommon(c, base) {
    const d = Uint8Array.from(base?.length === P.ZONE ? base : P.firstZone()), r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.zone) { r.mapped.push('the whole zone (same unit)'); return { data: fromBase64(c.extra.zone), report: r }; }
    const { set } = paramIO(P.ZONE_PARAMS, r), o = (c.osc || []).find(Boolean) || {}, n = (v, k, what) => { if (Number.isFinite(v)) set(d, k, clamp(Math.round(v * 127), 0, 127), what); }, e = c.amp?.env ?? {};
    set(d, 'shift', clamp(Math.round((Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0)), -99, 99), 'transpose'); n(c.amp?.level, 'level', 'level');
    set(d, 'l1', 127, 'envelope'); n(e.attack, 't1', 'attack'); n(e.decay, 't2', 'decay'); n(e.sustain, 'l2', 'sustain level'); n(e.sustain, 'l3', 'sustain level'); n(e.release, 't4', 'release'); set(d, 'l0', 0, 'envelope');
    if (Number.isFinite(c.voice?.bendUp)) set(d, 'bender', clamp(c.voice.bendUp, 0, 24), 'bend range');
    r.dropped.push('the waves: it plays the samples it holds');
    if (Number.isFinite(c.filter?.cutoff) && c.filter.cutoff < 1) r.dropped.push('the filter');
    if (c.lfo?.some?.(Boolean)) r.dropped.push('LFOs');
    if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects');
    if (c.name) r.dropped.push('the name (zones have numbers only)');
    return { data: d, report: tidy(r) };
  },
};

// ---------------------------------------------------------------- pages
const zone = U.memoryObject('zone', {
  label: 'Zones', banks, count: EACH, slotLabel: (b, i) => P.zoneNo(at(b, i)), names: (b) => (Number(b) === 0 ? P.FACTORY : null), scannable: () => false, note: (b) => (Number(b) === 0 ? 'The names are those of the sounds the factory zones have at first.' : 'The zones of USER BANK A and b, and those behind them.'),
  fetch: (api, b, i) => U.open(api.g, 'zone', at(b, i)),
  store: (b, i, ctx, d) => { const n = at(b, i); stateOf(ctx).live.zone = { n, d: Uint8Array.from(d) }; return M.messages('zone', n, d, dev(ctx)); },
  storeQuestion: (b, i) => `Store as zone ${P.zoneNo(at(b, i))} of the ${N}? This replaces what is there. From then on, changes here are changes there.`,
}, {
  page: 'Zones', icon: '▦', label: 'Zone', cols: 3, init: () => P.firstZone(), params: P.ZONE_PARAMS, name: () => '', sections: [{ key: 'zone', label: 'Zone' }], badge: undefined,
  groupInfo: { Envelope: { wide: true, envelope: { times: ['t1', 't2', 't3', 't4'], levels: ['l1', 'l2', 'l3', 'l0'], start: 'l0', sustain: 2 } } },
  note: 'A zone says which sample plays, from which pads and how. Changes go into the zone at once.', ...zoneCommon,
});
const sample = U.memoryObject('sample', {
  label: 'Samples', banks: [[0, 'Factory (P)'], [1, 'Memory (r)']], count: EACH, slotLabel: (b, i) => P.sampleNo(at(b, i)), scannable: () => false, writable: () => false, fetch: (api, b, i) => U.open(api.g, 'sample', at(b, i)), store: undefined, storeQuestion: undefined,
}, {
  page: 'Samples', icon: '◫', label: 'Sample', cols: 3, init: () => P.sampleOf(), params: P.SAMPLE_PARAMS, name: () => '', sections: [{ key: 'sample', label: 'Sample' }], mainlib: false,
  warning: (ctx) => (ctx && stateOf(ctx).live.sample ? null : 'Edit a sample of the list to see its settings.'),
  note: 'Points and tempo of a recorded sample; the factory samples are fixed. The sound itself is on the Sounds page.', toSyx: undefined, fromSyx: undefined,
});
const setup = U.setupObject({ page: 'Setup', icon: '⚙', label: 'Setup', init: P.firstSetup, params: P.SETUP_PARAMS, sections: [{ key: 'main', label: 'Setup' }], note: `One for the whole ${N}. Changes go into it at once.` });

// ---------------------------------------------------------------- dumps and the library
const isSds = (b) => b?.[0] === 0xf0 && b[1] === 0x7e && b.length > 5 && (b[3] <= 3 && b[3] > 0 || b[3] >= 0x7c);
const lib = U.library(), PLACES = 'settings of samples (they belong to the sounds in the memory)';
const SDS = { 1: 'sample header', 2: 'sample data', 3: 'request for a sample', 0x7c: 'wait', 0x7d: 'stop', 0x7e: 'send that again', 0x7f: 'taken' };
const label = (t) => String(t).replace(/\b(Zone|Sample|zone|sample) (\d+)\b/, (_m, w, n) => `${w} ${/zone/i.test(w) ? P.zoneNo(n - 1) : P.sampleNo(n - 1)}`);
const libraryItems = (msgs) => lib.libraryItems(msgs).filter((x) => x.object !== 'sample').map((x) => ({ ...x, label: label(x.label), ...(x.object === 'song' ? { object: null } : {}) }));
const skipOnSend = (raw) => (P.isPlaces(Uint8Array.from(raw)) ? PLACES : null);
const step = (key, n, more) => { const s = U.step(key, n, more); return { ...s, label: more?.label ?? label(s.label) }; };
const zones = upTo(COUNT).map((n) => step('zone', n, { entry: 'Zones', seconds: 0.2, quiet: 400, timeout: 2000 }));
const song = step('song', 0, { label: 'Song of the sequencer', seconds: 12, timeout: 15000, quiet: 2000, optional: true });

function simulate() {
  const own = { zone: upTo(COUNT).map((n) => P.firstZone(n)), sample: upTo(COUNT).map(() => P.sampleOf()), song: [new Uint8Array(P.SONG)], setup: [P.firstSetup()] }, first = {};
  const wave = (i) => { const words = [8820, 4410, 2205][i % 3], w = new Uint16Array(words); for (let k = 0; k < words; k++) w[k] = Math.round(0x8000 + 26000 * Math.exp((-4 * k) / words) * Math.sin((2 * Math.PI * k) / (120 + 30 * i))); return { words: w, loop: i % 3 === 0 }; };
  for (let i = 0; i < EACH; i++) { first[i] = wave(i); own.sample[i] = P.sampleOf({ words: first[i].words.length, seg: i, segs: 1, rate: 22050, ram: false }); }
  for (let i = 0; i < 3; i++) { first[EACH + i] = wave(i); own.sample[EACH + i] = P.sampleOf({ words: first[EACH + i].words.length, seg: i, segs: 1, rate: 22050 }); }
  const sim = U.simulator({ own, device: 0 }), dumps = simulateDumps(own.sample, first, 0);
  const whole = (b) => { if (!M.isRequest(b) || b[2] !== 0) return null; for (const key of Object.keys(own)) for (let n = 0; n < own[key].length; n++) if (M.bulkRequest(0, key, n).join() === b.join()) return M.messages(key, n, own[key][n], 0); return []; };
  return { state: { ...sim.state, sound: dumps.sound }, handle: (raw) => { const b = Uint8Array.from(raw); return isSds(b) ? dumps.handle(b) : whole(b) ?? sim.handle(b); } };
}

export const def = {
  simulate, fromDocs: true,
  coverage: `Edits the ${N}'s zones, recorded samples and setup as you change them, and moves the sounds as WAV files both ways. Built from its manuals, not checked on a unit. The song is only saved and sent back.`,
  sysex: { manufacturer: [0x41], model: M.model, deviceIdDefault: 0 }, identity: false,
  sds: false, // the Sounds page does it
  gapAfter: (raw) => (!M.isOwn(raw) || M.isRequest(raw) ? 0 : 40),
  unitSetup: [
    { name: 'Basic MIDI channel', value: '1', where: 'BASIC MIDI CH', need: 'all reading and changes.', required: true, more: 'Hold the button to see it. The device ID is the channel less 1. With another channel set that number on the Connect page. OFF does not work.' },
  ],
  ...lib, isOwn: (b) => M.isOwn(b) || isSds(b), isRequest: (b) => M.isRequest(b) || (isSds(b) && b[3] === 3),
  describe: (raw) => { const b = Uint8Array.from(raw); return isSds(b) ? `${N}: ${SDS[b[3]]}` : label(lib.describe(b) ?? '') || null; },
  libraryItems, skipOnSend,
  requests: [step('setup', 0, { label: 'Setup', seconds: 0.2 }), song], fullDump: [step('setup', 0, { label: 'Setup', seconds: 0.2 }), ...zones, song],
  objects: [zone, sample, S.object, setup],
  midiNotes: [
    'Notes 24 to 59 play the three factory banks, 60 to 83 the user banks, on the channel of each zone. It has no program change.',
    'The editor does not delete samples, load performances or use the disk: do that on the unit.',
    'Zones of the user and all recorded samples are lost when it is switched off.',
  ],
};
export default def;
export { P, S, firstSound };
