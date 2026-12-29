// Roland E-600 Intelligent Keyboard (1999): its GS sound source with one insertion effect, from its MIDI Implementation and owner's manual alone
// (docs/devices/roland-e-600.md). The shared part is roland-sc-common.js with roland-gs-oneway.js. Nothing ran in an emulator or on hardware.
//
// The unit takes settings and answers no request. Its manual allows only whole settings of its address map, so every setting is a message of its own:
// no runs of bytes, no bulk blocks (the manual names their addresses, not their contents).
import { dt1, parseDt1 } from '../../core/midi/roland.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { ccName } from '../../core/music.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { GS_MODEL, PART_SIZE, BLOCK_OF_PART } from './roland-gs.js';
import { soundCanvas } from './roland-sc-common.js';
import { oneWay } from './roland-gs-oneway.js';
import { insertionEffects } from './roland-sc88pro-efx.js';
import { pools, UNIT, MIDI_TONES, MORE_KITS, EFFECTS, EFX_TEXTS } from './roland-e600-data.js';

const NAME = 'E-600', upTo = (n) => Array.from({ length: n }, (_, i) => i), OFFON = [[0, 'Off'], [1, 'On']], dev = (ctx) => ctx?.deviceId ?? 0x10, set = (addr, data, ctx) => dt1(GS_MODEL, dev(ctx), addr, Array.from(data));
const SC = soundCanvas({
  id: 'roland-e600', name: NAME, data: UNIT, pools, generation: 2, ident: /^$/, options: { voices: 64, bendMin: 0x40, voiceLimit: false, receiveBankLsb: true },
  coverage: 'Edits the GS sound source: 16 parts, both drum maps, reverb, chorus, the insertion effect and the organ footages. Selects all 547 tones. Styles, songs and User Programs do not go over MIDI. Built from its manuals, not checked on a unit.',
  unitSetup: [{ name: 'Local Control', value: 'On', where: '[Function], then the page Local Control', need: 'hearing the unit when you play its keys.', when: 'You play on the unit itself.' }],
}), { GS } = SC;
for (const p of GS.PARTS) if (p.mid === 0x10 && (p.a === 0x1f || p.a === 0x20)) p.max = 0x5f;

// ------------------------------------------------------------------ whole sends, one setting a message
const isDrums = (d, b) => !!(d[b * PART_SIZE + 5] & 0x30), chanOf = (d, b) => d[b * PART_SIZE + 4];
/** A tone by SysEx is one of the list with CC 32 = 0: the bank number goes first, on the channel of the part. */
const bankZero = (d, b) => (chanOf(d, b) < 16 && !isDrums(d, b) ? [[0xb0 | chanOf(d, b), 32, 0]] : []);
const wires = upTo(16).map((b) => { const own = new Map(); for (const p of GS.PARTS) if (p.wire && !p.hidden && p.block === b) own.set(p.wire.addr.join(), p.wire); const order = (w) => (w.addr[1] >> 4 !== 1 ? 3 : { 2: 0, 0x15: 1, 0: 2 }[w.addr[2]] ?? 3); return [...own.values()].sort((x, y) => order(x) - order(y)); });
const partsMessages = (d, ctx) => upTo(16).flatMap((b) => wires[b].flatMap((w) => [...(w.addr[1] >> 4 === 1 && !w.addr[2] ? bankZero(d, b) : []), set(w.addr, w.get(d), ctx)]));
const DRUM_WIRES = GS.DRUMS.filter((p) => p.wire && !p.hidden && p.note > 23 && p.note < 89);
const drumsMessages = (d, ctx) => DRUM_WIRES.map((p) => set(p.wire.addr, p.wire.get(d), ctx));
const systemMessages = (d, ctx) => GS.systemMessages(d, ctx).filter((m) => m[6] !== 1 || m[7] >= 0x10); // 40 01 00, the name of the Sound Canvas, is not in the manual
const ONE = oneWay(SC, { name: NAME, build: { gsSystem: systemMessages, gsParts: partsMessages, gsDrums: drumsMessages }, unnamed: ['gsSystem', 'gsDrums'], bulks: false });

// ------------------------------------------------------------------ the insertion effect: 40 03 xx, and 40 4x 23, the type a part goes through
const FX = 32, FX_SIZE = FX + 16, THRU = 1, fxs = insertionEffects({ EFFECTS, EFX_TEXTS }), typeAt = (d) => d[0] * 256 + d[1], startOf = (type) => fxs.byType.get(type)?.start ?? [], nameOf = (d) => fxs.byType.get(typeAt(d))?.name ?? 'Thru';
const SENDS = [0x17, 0x18, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e], SOURCES = [[0, 'Off'], ...upTo(0x5f).map((i) => [i + 1, ccName(i + 1) === `CC ${i + 1}` ? ccName(i + 1) : `CC ${i + 1} ${ccName(i + 1)}`]), [0x71, 'Channel aftertouch'], [0x72, 'Pitch bend']];
const joined = (d, b, ctx) => set([0x40, 0x40 | b, 0x23], d[FX + b] ? [d[0], d[1]] : [0, 0], ctx), byte = (d, k, ctx) => set([0x40, 3, k], [d[k]], ctx);
const chosen = (d) => { startOf(typeAt(d)).forEach((x, i) => { d[3 + i] = x; }); d[0x17] = 0; d[0x18] = 0; };
const firstEffect = () => { const d = new Uint8Array(FX_SIZE); d[1] = THRU; d[0x1a] = 127; d[0x1c] = 127; d[0x1e] = 127; return d; };
const FX_PARAMS = fxs.params({ at: 0 }).filter((p) => ![0x19, 0x1f, 2, 0x1a].includes(p.offset)).map((p) => (p.offset ? { ...p, ...(p.offset === 0x1b || p.offset === 0x1d ? { options: SOURCES } : {}), send: (_v, ctx, d) => byte(d, p.offset, ctx) } : {
  ...p, help: 'Sets its parameters to their starting values.', after: chosen, send: (_v, ctx, d) => [set([0x40, 3, 0], d.slice(0, 2), ctx), ...upTo(16).filter((b) => d[FX + b]).map((b) => joined(d, b, ctx))],
}));
FX_PARAMS.push({ key: 'fxDepth', label: 'Effect depth', group: 'Sends and controllers', offset: 0x1a, min: 0, max: 127, help: '0: only the dry sound, 127: only the effect', send: (_v, ctx, d) => byte(d, 0x1a, ctx) });
BLOCK_OF_PART.forEach((b, i) => FX_PARAMS.push({ key: `part${i + 1}`, label: `Part ${i + 1}`, group: 'Parts through the effect', offset: FX + b, options: OFFON, control: 'switch', send: (_v, ctx, d) => joined(d, b, ctx) }));
const effectMessages = (d, ctx) => [set([0x40, 3, 0], d.slice(0, 2), ctx), ...upTo(20).map((i) => byte(d, 3 + i, ctx)), ...SENDS.map((k) => byte(d, k, ctx)), ...upTo(16).map((b) => joined(d, b, ctx))];

// ------------------------------------------------------------------ organ footages (40 4x 51, always 11 bytes) and TONE REMAIN (40 1x 25)
const ROW = 12, ORGAN_SIZE = 16 * ROW, FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"], ON = 15;
const footages = (d, b, ctx) => set([0x40, 0x40 | b, 0x51], [0, ...d.slice(b * ROW + 1, b * ROW + 11)], ctx), remain = (d, b, ctx) => set([0x40, 0x10 | b, 0x25], [d[b * ROW]], ctx);
const ORGAN_PARAMS = BLOCK_OF_PART.flatMap((b, i) => {
  const all = { section: `p${i + 1}` }, at = b * ROW;
  return [
    ...FEET.map((f, k) => ({ ...all, key: `p${i + 1}.f${k}`, label: f, group: 'Footages', offset: at + 2 + k, options: [[0, 'Off'], [ON, 'On']], control: 'switch', send: (_v, ctx, d) => footages(d, b, ctx) })),
    { ...all, key: `p${i + 1}.perc`, label: 'Percussion', group: 'Footages', offset: at + 1, options: [[0, 'Off'], [1, "4', short"], [2, "2 2/3', short"], [0x41, "4', long"], [0x42, "2 2/3', long"]], send: (_v, ctx, d) => footages(d, b, ctx) },
    { ...all, key: `p${i + 1}.remain`, label: 'Tone remain', group: 'Part', offset: at, options: OFFON, control: 'switch', help: 'On: notes that sound go on when another tone is chosen', send: (_v, ctx, d) => remain(d, b, ctx) },
  ];
});
const firstOrgan = () => { const d = new Uint8Array(ORGAN_SIZE); for (const b of upTo(16)) d[b * ROW] = 1; return d; };
const organMessages = (d, ctx) => upTo(16).flatMap((b) => [footages(d, b, ctx), remain(d, b, ctx)]);

// ------------------------------------------------------------------ messages back into the two pages
const own = (raw) => {
  const x = parseDt1(raw, GS_MODEL, 3); if (!x?.ok || x.addr[0] !== 0x40) return null; const [, mid, a] = x.addr, hi = mid >> 4, n = x.data.length;
  if (mid === 3) return { ...x, page: 'gsEffect' }; if (hi === 4 && a === 0x23 && n === 2) return { ...x, page: 'gsEffect', part: mid & 15 };
  return (hi === 4 && a === 0x51 && n === 11) || (hi === 1 && a === 0x25 && n === 1) ? { ...x, page: 'gsOrgan', part: mid & 15 } : null;
};
function putFx(d, x, types) {
  if (x.part !== undefined) types[x.part] = x.data[0] * 256 + x.data[1];
  else if (!x.addr[2]) { const next = x.data[0] * 256 + x.data[1]; if (x.data.length === 2 && fxs.byType.has(next)) { const other = next !== typeAt(d); d.set(x.data, 0); if (other) chosen(d); } }
  else if (x.data.length === 1 && x.addr[2] > 2 && x.addr[2] < 0x1f && x.addr[2] !== 0x19) d[x.addr[2]] = x.data[0];
  for (const b of upTo(16)) d[FX + b] = types[b] && types[b] === typeAt(d) ? 1 : 0;
}
const putOrgan = (d, x) => { const at = x.part * ROW; if (x.addr[2] === 0x25) d[at] = x.data[0] & 1; else d.set(x.data.slice(1), at + 1); };
const from = (page, first, put) => (msgs) => { const d = first(), types = Array(16).fill(0); let hit = false; for (const m of msgs) { const x = own(m); if (x?.page === page) { put(d, x, types); hit = true; } } return hit ? d : null; };
const effectFrom = from('gsEffect', firstEffect, putFx), organFrom = from('gsOrgan', firstOrgan, putOrgan);

// ------------------------------------------------------------------ actions and pages
const everything = (g) => [...ONE.everything(g), ...effectMessages(g.objectData.gsEffect ?? firstEffect(), g.ctx), ...organMessages(g.objectData.gsOrgan ?? firstOrgan(), g.ctx)];
const ALL = { label: 'Send everything', title: `All five pages, for example after switching the ${NAME} on`, sends: true, run: async (api) => { api.send(everything(api.g)); return true; } };
/** The manual does not say if a GS reset ends the effect too, so the start of both pages follows it. */
const resetMessages = (ctx) => [GS.reset(ctx), ...effectMessages(firstEffect(), ctx), ...organMessages(firstOrgan(), ctx)];
const RESET = {
  label: 'GS reset', title: 'The unit and these pages go to the same starting values', sends: true,
  run: async (api) => { if (!(await api.confirm('GS reset', `Every part, drum map and effect of the ${NAME} goes back to its starting value. The pages here follow.`, 'Reset'))) return false; api.send(resetMessages(api.ctx)); api.g.setObjectData('gsEffect', firstEffect()); api.g.setObjectData('gsOrgan', firstOrgan()); return true; },
};
const LEAVE = {
  label: 'Leave GS mode', title: 'Back to the settings of the panel (the message "Exit GS mode")', sends: true,
  run: async (api) => { if (!(await api.confirm('Leave GS mode', `The ${NAME} goes back to the settings of its panel.`, 'Leave'))) return false; api.send(set([0x40, 0, 0x7f], [0x7f], api.ctx)); return true; },
};
const LIST = [...MIDI_TONES.map(([pc, msb, lsb, name]) => ({ pc, msb, lsb, label: `${String(pc + 1).padStart(3, '0')} ${name}` })), ...MORE_KITS.map(([pc, msb, lsb, name]) => ({ pc, msb, lsb, label: `Drum set ${pc + 1} ${name}` }))].map((x, i) => ({ ...x, value: String(i) }));
/** CC 32 = 40H-43H always works; any other list needs 40 1x 24 (Receive bank LSB) on. */
function openBank(api, ch, lsb) {
  if (!lsb || (lsb >= 0x40 && lsb <= 0x43)) return [];
  const d = Uint8Array.from(api.g.objectData.gsParts ?? GS_PARTS().init()), off = upTo(16).filter((b) => chanOf(d, b) === ch && d[b * PART_SIZE + 0x19]);
  for (const b of off) d[b * PART_SIZE + 0x19] = 0; if (off.length) api.g.setObjectData('gsParts', d);
  return off.map((b) => set([0x40, 0x10 | b, 0x24], [1], api.ctx));
}
const GS_PARTS = () => ONE.def.objects.find((o) => o.key === 'gsParts');
const MIDI_TONE = {
  label: 'All tones', title: 'Select one of all the unit\'s tones for a MIDI channel',
  run: async (api) => {
    const r = await api.form('Select a tone', [
      { key: 'ch', label: 'MIDI channel', type: 'select', value: '0', options: upTo(16).map((c) => ({ value: String(c), label: String(c + 1) })) },
      { key: 'tone', label: 'Tone', type: 'select', value: '0', options: LIST.map(({ value, label }) => ({ value, label })) },
    ], 'Send', 'Goes out as CC 0, CC 32 and a program change. The Tone list of this page has only the tones with CC 32 = 0, so it stays as it is. Drum sets are for a drum part (channel 10). Some tones switch Receive bank LSB on.');
    const t = r && LIST[Number(r.tone)], ch = Number(r?.ch); if (t) api.send([...openBank(api, ch, t.lsb), [0xb0 | ch, 0, t.msb], [0xb0 | ch, 32, t.lsb], [0xc0 | ch, t.pc]]);
  },
};
const NOTE = `Send only: the ${NAME} cannot send its settings. Click GS reset to start with the values shown here.`;
const page = (o) => ({ size: o.size, cols: 3, generator: false, actions: [RESET, ALL, LEAVE], ...o, sendAll: { label: `Send to ${NAME}`, title: o.title, memory: false, build: o.build }, toSyx: (d, ctx) => o.build(d, ctx).flat(), note: NOTE });
const effectPage = page({
  key: 'gsEffect', page: 'Insertion effect', icon: '◎', label: 'Insertion effect', size: FX_SIZE, params: FX_PARAMS, init: firstEffect, title: 'The effect and the parts that go through it', build: effectMessages, fromSyx: effectFrom, name: nameOf,
  toCommon: (d) => ({ model: 1, kind: 'effect', name: nameOf(d), effects: { modulation: { type: nameOf(d) } }, extra: { family: 'roland-e600-effect', data: Array.from(d), match: hashBytes(d) } }),
  fromCommon(c, now) {
    const r = emptyReport(), x = c?.extra; if (x?.family === 'roland-e600-effect' && x.data?.length === FX_SIZE) { r.mapped.push('Insertion effect (exact)'); return { data: Uint8Array.from(x.data, (v) => v & 127), report: tidy(r) }; }
    const d = Uint8Array.from(now?.length === FX_SIZE ? now : firstEffect()), want = String(c?.effects?.modulation?.type ?? '').toLowerCase(), hit = want && EFFECTS.find((e) => e.type[0] && want.includes(e.name.toLowerCase()));
    if (hit) { d.set(hit.type); chosen(d); r.approximated.push(`Effect: ${hit.name} with its starting values`); } else r.dropped.push('Nothing in the source fits an effect of the unit: it stays as it is');
    for (const key of Object.keys(c?.effects ?? {})) if (key !== 'modulation') r.dropped.push(`Effect ${key}`);
    return { data: d, report: tidy(r) };
  },
});
const organPage = page({
  key: 'gsOrgan', page: 'Organ', icon: '▣', label: 'Organ footages', size: ORGAN_SIZE, params: ORGAN_PARAMS, init: firstOrgan, title: 'The footages of all parts', build: organMessages, fromSyx: organFrom, name: () => '', mainlib: false,
  sections: upTo(16).map((i) => ({ key: `p${i + 1}`, label: `Part ${i + 1}` })), sectionLabel: 'Parts', groupInfo: { Footages: { note: 'The manual lists these without saying which tones use them.' } },
});
for (const o of ONE.def.objects) { o.actions = [RESET, ALL, LEAVE, ...(o.key === 'gsParts' ? [MIDI_TONE] : [])]; if (o.key === 'gsParts') { const plain = o.sendParam; o.sendParam = (p, v, d, ctx) => { const m = plain(p, v, d, ctx); return p.mid === 0x10 && p.a === 0 && bankZero(d, p.block).length ? [...bankZero(d, p.block), m] : m; }; } }

// ------------------------------------------------------------------ library and demo unit
const recognise = (raw) => !!own(raw) || GS.carries(raw);
function libraryItems(msgs) {
  const mine = msgs.filter(own), fx = effectFrom(mine), organ = organFrom(mine), of = (k) => mine.filter((m) => own(m).page === k);
  return [...GS.libraryItems(msgs.filter((m) => !own(m))), ...(fx ? [{ key: 'gsEffect', label: effectPage.label, name: nameOf(fx), object: 'gsEffect', data: fx, msgs: of('gsEffect') }] : []), ...(organ ? [{ key: 'gsOrgan', label: organPage.label, name: '', object: 'gsOrgan', data: organ, msgs: of('gsOrgan') }] : [])];
}
const describe = (raw) => { const x = own(raw); return x ? (x.page === 'gsEffect' ? 'GS insertion effect' : 'Organ footages') : GS.describe(raw); };
function simulate() {
  const gs = ONE.def.simulate(), state = { ...gs.state, effect: firstEffect(), organ: firstOrgan(), types: Array(16).fill(0) };
  return { state, handle(b) { const x = b[2] === 0x10 ? own(b) : null; if (x) { if (x.page === 'gsEffect') putFx(state.effect, x, state.types); else putOrgan(state.organ, x); return null; } return gs.handle(b); } };
}

export default {
  ...ONE.def, simulate, fromDocs: true, recognise, describe, libraryItems,
  // 50 ms after a GS reset (manual, p. 6)
  gapAfter: (b) => (b[0] !== 0xf0 ? 0 : b[5] === 0x40 && !b[6] && b[7] === 0x7f ? 80 : 5),
  objects: [...ONE.def.objects, effectPage, organPage],
  midiNotes: ['The unit receives on all 16 channels, part 10 plays drums. Program changes with CC 0 and CC 32 select 547 tones and 13 drum sets.', 'Its MIDI OUT carries what you play, not its settings.'],
};
export const _test = { GS, partsMessages, drumsMessages, systemMessages, effectMessages, organMessages, resetMessages, firstEffect, firstOrgan, everything };
