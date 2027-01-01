// Generalmusic Genesys Ensemble Grand (docs/devices/gem-genesys.md): a digital piano with the arranger, sounds and MIDI of the WK8. Its own
// OS 1.03 was read and run in an emulator (tools/gem/wk_unit.mjs, tests/gem-genesys-emu.test.js), not on hardware.
//
// It takes the dumps of the WK8 (gem-wk-common.js), but this OS cannot send its user sounds, presets and style presets: it answers with the
// setup only. The preset being played can be read setting by setting, except what no message carries. So the slots here store only.
import { COMMON_MODEL } from '../../core/mainlib/common.js';
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { chan } from './gem-dump-io.js';
import * as X from './gem-equinox-protocol.js';
import * as P from './gem-wk-params.js';
import * as T from './gem-wk-translate.js';
import { wkUnit } from './gem-wk-common.js';
import * as G from './gem-genesys-params.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), three = (n) => String(n + 1).padStart(3, '0');
const NAME = 'Genesys', FAMILY = 'gem-genesys';
const base = wkUnit({ model: NAME, word: 'Preset', real: 'Preset', style: 'Style Preset', pads: true, bassFollow: false, outs: true, polarity: true });
const [, played, global] = base.objects, send = (type, files, ctx) => X.buildDump(type, files, type === 2 ? 'Preset' : 'Style Preset', { ...chan(ctx), version: 0 });

// ------------------------------------------------------------------ slots: a dump clears the bank it goes to, so the ones sent before go along
const sent = new WeakMap(), nobody = {};
const sentOf = (ctx) => { const key = ctx?.data || nobody; if (!sent.has(key)) sent.set(key, new Map()); return sent.get(key); };
const isStyle = (b) => b === G.BANKS;
const others = (b, i, ctx) => [...sentOf(ctx).values()].filter((f) => f.bank === b && f.program !== i);
const slots = {
  label: 'User presets', banks: [...upTo(G.BANKS).map((b) => [b, `User bank ${b + 1}`]), [G.BANKS, 'Style presets']], count: (b) => (isStyle(b) ? G.STYLES : 8), slotLabel: (b, i) => (isStyle(b) ? `Style ${three(i)}` : String(i + 1)), name: P.performanceName,
  store: (b, i, ctx, d) => {
    if (isStyle(b)) return send(3, [{ bank: i, program: 0, content: Array.from(d) }], ctx);
    const f = { bank: b, program: i, content: Array.from(d) }, files = [...others(b, i, ctx), f].sort((x, y) => x.program - y.program); sentOf(ctx).set(b * 8 + i, f); return send(2, files, ctx);
  },
  storeQuestion: (b, i, ctx) => {
    if (isStyle(b)) return `Store this preset for style ${three(i)}? This replaces the style preset in that slot. The ${NAME} cannot send it first.`;
    const n = others(b, i, ctx).length;
    return `Store this preset in user bank ${b + 1}, ${i + 1}? The ${NAME} deletes all 8 presets of this bank first and cannot send them.${n ? ` The ${n} that you stored in it before from here go${n === 1 ? 'es' : ''} along.` : ''} Save the bank to disk on the ${NAME} if you need it.`;
  },
  note: `The ${NAME} cannot send its user presets. A store deletes the other presets of the bank, except those that you stored from here since you opened the page. User banks 17 to 32 cannot be reached over MIDI.`,
};

// ------------------------------------------------------------------ Head Library
function toCommon(d) {
  const c = T.performanceToCommon(d);
  return { ...c, keyMode: d[0xf6] === 1 ? 'layer' : [2, 4, 5, 6, 7].includes(d[0xf6]) ? 'split' : 'multi', parts: c.parts.map((p, n) => ({ ...p, name: G.nameOnPart(d, n) })), extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d.subarray(0x19)) } };
}
function fromCommon(c) {
  const own = c?.model === COMMON_MODEL && c.extra?.family === FAMILY && c.extra.preset ? fromBase64(c.extra.preset) : null;
  if (own?.length === P.PERFORMANCE) return { data: own, report: { mapped: ['every setting'], approximated: [], dropped: [] } };
  const { extra: _x, ...plain } = c, r = T.performanceFromCommon(plain);
  for (const n of upTo(P.TRACKS)) G.setSound(r.data, P.TRACK + n * P.TRACK_SIZE, P.getBank(r.data, P.TRACK + n * P.TRACK_SIZE), P.getProgram(r.data, P.TRACK + n * P.TRACK_SIZE));
  return r;
}

// ------------------------------------------------------------------ the preset
const preset = {
  ...played, key: 'preset', page: 'Preset', label: 'Preset', init: G.initPreset, params: G.presetParams(), namesFrom: undefined,
  sections: played.sections.map((s) => ({ ...s, label: s.label.replace('Track', 'Part') })), layout: played.layout.map((l) => (l.group === 'Play mode' ? { group: 'Keyb. mode' } : l)),
  groupInfo: { 'MIDI in filters': { note: 'What the part does not take from MIDI IN.' }, 'MIDI out filters': { note: 'What the part does not send to MIDI OUT.' } },
  multi: { ...played.multi, label: 'Parts', partLabel: (n, d) => `${n + 1} ${(d && G.nameOnPart(d, n)) || `Part ${n + 1}`}`, note: 'Each part has its own port and channel. If Midi lock is On (Global page), the unit uses the channels on that page.' },
  fetch: async (api) => {
    const o = chan(api.ctx), d = Uint8Array.from(api.data?.length === P.PERFORMANCE ? api.data : G.initPreset());
    for (const [object, t, field, offset, count, more] of G.PRESET_READS) {
      const m = await api.request(X.askLive(object, t, field, count, o), (raw) => { const a = X.parseLive(raw); return a?.object === object && a.track === t && a.field === field; }, (raw) => X.parseLive(raw, more)); d.set(m.data.slice(0, count), offset);
    }
    return G.settle(d);
  },
  note: `Get from device reads the preset that the ${NAME} plays now, except its name, style, Keyb. mode, pedals, pads, velocity range, Touch sens. and Modulation. The unit does not send these: they stay as they are here, and you hear a change to them only after Store.`,
  actions: [{ label: 'Init', title: 'Parts 1 to 16 on channels 1 to 16', run: async (api) => api.setData(G.initPreset()) }, played.actions[1]],
  sendAll: { label: `Send to ${NAME}`, title: 'Sends to the preset being played what it takes at once. For the rest, use Store', memory: false, build: (d, ctx) => G.PRESET_WRITES.map(([object, t, field, offset, count]) => X.setLive(object, t, field, Array.from(d.subarray(offset, offset + count)), chan(ctx))) },
  slots, toCommon, fromCommon,
};
const settings = { ...global, params: G.globalParams(), sections: G.GLOBAL_SECTIONS };

// ------------------------------------------------------------------ demo mode: a preset of our own, and no dump but the setup
function simulate() {
  const unit = base.simulate(), d = G.initPreset(); P.namePerformance(d, 'Demo'); upTo(4).forEach((n) => G.setSound(d, P.TRACK + n * P.TRACK_SIZE, 0, 24 + 8 * n));
  const find = (object, t, field) => { const r = G.PRESET_READS.find((x) => x[0] === object && x[1] === t && field >= x[2] && field < x[2] + x[4]); return r && { at: r[3] + field - r[2], more: r[5] }; };
  return { handle(raw) {
    const m = Array.from(raw), p = X.parseMessage(m);
    if (p?.step === X.STEP.request && m[6] !== 0) return [];
    if (m[1] === X.MAKER && (m[2] & 0xf0) === 0x30) {
      const set = m[3] === 1, place = set ? find(m[7], m[6], m[8]) : find(m[6], m[5], m[7]);
      if (place && set) { for (let i = 9, k = 0; i + 1 < m.length - 1; i += 2, k++) d[place.at + k] = (m[i] << 4) | m[i + 1]; return []; }
      if (place) { const v = upTo(m[10]).flatMap((i) => { const x = (d[place.at + i] + place.more) & 255; return [x >> 4, x & 15]; }), out = [X.MAKER, m[2], 1, 1, 0x12, m[5], m[6], m[7], ...v]; return [[0xf0, ...out, out.reduce((a, x) => a ^ x, 0), 0xf7]]; }
    }
    return unit.handle(raw);
  } };
}

export default {
  ...base, coverage: `Edits the preset being played, stores user presets and style presets, and edits the global settings. OS 1.03 cannot send its user sounds, presets and style presets, so the complete dump holds the setup only. Sounds, styles and songs from files travel as whole dumps. Checked with its OS in an emulator, not on a ${NAME}.`,
  unitSetup: [
    { name: 'System Exclusive', value: 'On', where: 'On the Edit MIDI page, select General set.', need: 'everything this editor reads and sends.', required: true, more: `If it is Off, the ${NAME} ignores all messages.` },
    { name: 'SysExc Device ID', value: 'The device ID set here', where: 'On the same page', need: 'everything this editor reads and sends.', required: true, more: 'The unit has two sets of 1 to 16. The first set is for MIDI port 1.' },
  ],
  simulate,
  libraryItems: (msgs, ctx) => base.libraryItems(msgs, ctx).map((item) => (item.object === 'performance' ? { ...item, object: 'preset' } : item.object === 'sound' ? { key: item.key, label: item.label, name: item.name, msgs: item.msgs } : item)),
  fullDump: base.fullDump.slice(0, 1), requests: base.requests.slice(0, 1),
  objects: [preset, settings],
};
