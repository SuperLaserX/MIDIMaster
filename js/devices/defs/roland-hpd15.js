// Roland HandSonic HPD-15 (2000): hand percussion pad with 15 pads, D Beam and two ribbons. The patch that plays, 80 user patches, the patch chains and the system,
// over its own messages. Built from its owner's manual alone (roland-hpd15-model.js, docs/devices/roland-hpd-15.md); nothing ran in an emulator or on hardware.
// Reading, storing and the library: roland-td-early.js, made for the TD-5 and its relatives. Unlike those, the HPD-15 has an edit buffer.
import * as P from './roland-hpd15-model.js';
import { tdEditor, soundTable, upTo } from './roland-td-early.js';
import { tdTranslate } from './roland-td-early-translate.js';
import { byteName } from '../generic/namefield.js';
import { clamp } from './translate-helpers.js';

const { M, SOUNDS, OFF } = P, N = 'HPD-15', dev = (ctx) => (ctx?.deviceId ?? 0x10) & 31, USER = 0, wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const U = tdEditor({ M, dev, named: { patch: P.name.get, temp: P.name.get }, WHERE: { chain: (n) => `Chain ${n + 1}` } }), { stateOf } = U;
/** The channel of the pads: from the system once it was read; null when it is OFF. */
const padChannel = (ctx) => { const s = stateOf(ctx).system, c = s ? s[P.PAD_CH] : 9; return c < 16 ? c : null; };
/** Bank 0: user. 1 and 2: the presets, 128 and 32. */
const recall = (b, i, ctx) => { const ch = padChannel(ctx); return ch === null ? [] : [[0xb0 | ch, 0, Number(b)], [0xb0 | ch, 32, 0], [0xc0 | ch, i]]; };

const T = tdTranslate({
  id: 'roland-hpd15', what: 'patch', size: P.SIZE, first: P.firstPatch, names: P.NAMES, forNote: P.forNote, nameOf: P.name.get, setName: P.name.put,
  places: SOUNDS.map((s) => ({ label: s.label, note: (d) => P.noteOf(d, s.at) })), byNote: Object.fromEntries(P.FIRST_NOTES.map((n, i) => [n, i])), spare: upTo(15), reverb: (d) => (d[P.FX + 2] ? d[P.FX + 3] / 127 : null),
  get: (d, i) => { const { at } = SOUNDS[i], n = P.wide(d, at), pan = P.panAt(d, at); return { inst: n >= OFF || P.noteOf(d, at) < 0 ? null : n, level: d[at + 8] / 127, pan: pan > 127 ? 0 : (pan - 64) / 63, send: d[at + 14] / 127 }; },
  set: (d, i, x) => {
    const { at } = SOUNDS[i]; P.putWide(d, at, x.inst); P.putWide(d, at + 4, 2400); d.set([31, 31, 31], at + 11); P.putNote(d, at, x.note);
    if (x.level !== undefined) d[at + 8] = clamp(x.level * 127, 0, 127);
    if (x.pan !== undefined) P.putPan(d, at, clamp(64 + x.pan * 63, 1, 127));
    if (x.send !== undefined) d[at + 14] = clamp(x.send * 127, 0, 127);
  },
  off: (d, i) => P.putWide(d, SOUNDS[i].at, OFF),
});

// ---------------------------------------------------------------- the patch: every change goes to the one that plays
const playing = (d, ctx) => P.whole(M.messages('temp', 0, Uint8Array.from(d), dev(ctx)));
const readUser = async (api, i) => { const d = await U.readObject(api.g, 'patch', i); stateOf(api.g).names.patch.set(i, P.name.get(d)); return d; };
const PRESETS = [[1, 'Presets 1-128', 0, 128], [2, 'Presets 129-160', 128, 160]], namesOf = (b) => { const p = PRESETS.find(([k]) => k === Number(b)); return p ? P.D.PRESETS.slice(p[2], p[3]) : null; };
/** For the page: a user patch is read and put into the edit buffer; a preset, which the unit does not send, is chosen on the unit and read from there. */
async function edit(api, b, i) {
  if (Number(b) === USER) { const d = await readUser(api, i); await api.send(playing(d, api.ctx)); return d; }
  const out = recall(b, i, api.ctx); if (!out.length) throw new Error('A program change chooses the preset, and the pads have no channel. Set one on the System page.');
  await api.send(out); await wait(300); return U.readObject(api.g, 'temp', 0);
}
const nameOf = (d) => P.name.get(d) || '(no name)';
const patch = {
  key: 'patch', page: 'Patch', icon: '▦', label: 'Patch', size: P.SIZE, cols: 3, init: P.firstPatch, params: P.PATCH_PARAMS, name: nameOf,
  nameField: { ...byteName({ at: P.COM + 11, length: P.NAME }), help: 'Letters, digits and signs', send: (d, ctx, before) => (before ? M.changes('temp', 0, before, Uint8Array.from(d), dev(ctx)) : null) },
  sections: [['pads', 'Instruments'], ['sets', 'Pad sets'], ['fx', 'Effects'], ['lfo', 'LFO'], ['patch', 'Patch'], ...SOUNDS.map((s) => [s.section, s.label])].map(([key, label]) => ({ key, label })),
  kit: soundTable(SOUNDS, (d, s) => P.instText(P.wide(d, s.at)), [['group', 'Group'], ['0', 'Instrument'], ['8', 'Level'], ['9', 'Pan'], ['4', 'Pitch'], ['11', 'Decay'], ['13', 'Color'], ['14', 'Reverb'], ['35', 'Note']], P.soundParam),
  groupInfo: { 'Multi-effects settings': { envelope: false }, LFO: { note: 'One for the whole patch.', envelope: false }, ...Object.fromEntries(SOUNDS.map((s) => [`${s.label} sound`, { envelope: false }])) },
  fetch: (api) => U.readObject(api.g, 'temp', 0),
  sendParam: (p, _v, d, ctx) => { const to = Uint8Array.from(d), was = Uint8Array.from(d); was[p.offset] ^= 1; return M.changes('temp', 0, was, to, dev(ctx)); },
  sendAll: { label: `Send to ${N}`, title: `Play this patch on the ${N}. Nothing is stored`, memory: false, build: playing },
  slots: {
    label: 'Patches', banks: [[USER, 'User'], ...PRESETS.map(([k, t]) => [k, t])], count: (b) => namesOf(b)?.length ?? P.USERS, slotLabel: (b, i) => (Number(b) === USER ? P.userNo(i) : String(i + 1 + (Number(b) === 2 ? 128 : 0))), name: nameOf,
    names: namesOf, writable: (b) => Number(b) === USER, needs: 'reply', storeNeeds: 'sysex', namesOnOpen: false, recall, fetch: edit,
    fetchName: async (api, _b, i) => nameOf(await readUser(api, i)),
    store: (_b, i, ctx, d) => { stateOf(ctx).names.patch.set(i, P.name.get(d)); return M.messages('patch', i, Uint8Array.from(d), dev(ctx)); },
    storeQuestion: (_b, i, ctx) => { const was = stateOf(ctx).names.patch.get(i); return `Store as ${P.userNo(i)} of the ${N}? This replaces ${was ? `"${was}"` : 'what is there'}.`; },
    note: (b) => (Number(b) === USER ? 'The names come with the whole patches, one by one.' : `The ${N} does not send its presets: Edit chooses one there, then reads it.`),
  },
  toSyx: playing, fromSyx: (msgs) => [...M.gather(msgs).values()].find((o) => (o.key === 'temp' || o.key === 'patch') && o.whole)?.data ?? null,
  category: () => 'none', patchKinds: ['rhythm'], toCommon: T.toCommon, fromCommon: T.fromCommon,
};
const chain = U.memoryObject('chain', { label: 'Patch chains', slotLabel: (_b, i) => String(i + 1), note: () => 'Edit reads a chain. Changes go into it at once.' }, {
  page: 'Patch chains', icon: '⛓', label: 'Patch chain', cols: 1, init: P.firstChain, name: () => '', namesFrom: ['patch'], sections: [{ key: 'steps', label: 'Steps' }], mainlib: false,
  params: P.CHAIN_PARAMS.map((p, i) => ({ ...p, dynamic: (_d, ctx) => ({ options: P.stepList(i === P.STEPS - 1, ctx ? stateOf(ctx).names.patch : null) }) })),
  groupInfo: { Steps: { note: 'The patches in the order they are played, up to END, LOOP or a jump to another chain.', steps: false } },
});
const system = (() => {
  const o = U.setupObject({ page: 'System', icon: '⚙', label: 'System', init: P.firstSystem, params: P.SYSTEM_PARAMS, sections: [{ key: 'main', label: 'System' }, { key: 'pads', label: 'Pads' }, { key: 'trig', label: 'Trigger input' }], note: `One for the whole ${N}. Changes go into it at once.` }, 'system');
  const keep = (x, d) => { stateOf(x).system = Uint8Array.from(d); };
  return { ...o, fetch: async (api) => { const d = await o.fetch(api); keep(api.g, d); return d; }, sendParam: (p, v, d, ctx) => { keep(ctx, d); return o.sendParam(p, v, d, ctx); }, sendAll: { ...o.sendAll, build: (d, ctx) => { keep(ctx, d); return o.sendAll.build(d, ctx); } } };
})();

// ---------------------------------------------------------------- dumps and the library
const PTN = 0x20, isEnd = (b) => b[0] === PTN && b[1] === 0x7f && b[2] === 0x7f && b[3] === 0x7f, body = (m) => M.bodyOf(Uint8Array.from(m?.raw ?? m ?? [])), ask = (ctx, at, size) => M.message(dev(ctx), 0x11, [...at, ...size]);
const lib = U.library({ label: 'user patterns', test: (b) => b[0] === PTN, end: isEnd }), libraryItems = (msgs) => lib.libraryItems(msgs).map((x) => (x.object === 'temp' ? { ...x, object: 'patch' } : x));
const systemAll = {
  label: 'System and patch chains', bytes: (ctx) => ask(ctx, [0x10, 0, 0, 0], [1, 0, 0, 0]), accept: (raw) => ['system', 'chain'].includes(M.parse(Uint8Array.from(raw))?.key),
  expect: (l) => { const all = M.gather(l); return !!all.get('system 0')?.whole && upTo(P.CHAINS).every((n) => all.get(`chain ${n}`)?.whole); }, timeout: 4000, quiet: 1500, gap: 100, seconds: 2,
};
const patterns = { label: 'User patterns U01-U99', bytes: (ctx) => ask(ctx, [PTN, 0, 0, 0], [0, 0, 0, 0]), accept: (raw) => body(raw)?.[0] === PTN, expect: (l) => { const b = body(l.at(-1)); return !!b && isEnd(b); }, timeout: 5000, quiet: 3000, gap: 100, seconds: 60 };
const patches = upTo(P.USERS).map((i) => U.step('patch', i, { label: `Patch ${P.userNo(i)}`, entry: 'Patches', seconds: 3 }));

// ---------------------------------------------------------------- demo mode: contents of our own
export function simulate() {
  const own = { temp: [], patch: [], system: [P.firstSystem()], chain: upTo(P.CHAINS).map(P.firstChain) }, DEV = 0x10;
  for (let i = 0; i < P.USERS; i++) { const d = P.name.put(P.firstPatch(), `Demo ${i + 1}`); SOUNDS.forEach((s, k) => { if (k % 4 === i % 4) P.putWide(d, s.at, (P.wide(d, s.at) + 5 * i) % OFF); }); own.patch.push(d); }
  upTo(3).forEach((i) => P.pair(own.chain[0], 2 * i, 160 + i)); own.temp[0] = own.patch[0].slice(); let bank = 0;
  return U.simulator({
    own, device: DEV, identity: [0x41, 0x2e, 0x01, 0, 0, 0, 2, 0, 0],
    answer: ([a, x, y, z]) => (x || y || z ? [] : a === 0x10 ? P.whole([...M.messages('system', 0, own.system[0], DEV), ...own.chain.flatMap((d, i) => M.messages('chain', i, d, DEV))]) : a === PTN ? [[PTN, 1, 0, 0, 0], [PTN, 0x7f, 0x7f, 0x7f, 0]].map((b) => M.message(DEV, 0x12, b)) : []),
    short: (b, st) => {
      if ((b[0] & 15) !== own.system[0][P.PAD_CH]) return;
      if (b[0] >> 4 === 11 && !b[1]) bank = b[2];
      const names = namesOf(bank); if (b[0] >> 4 !== 12 || bank > 2 || b[1] >= (names?.length ?? P.USERS)) return;
      st.kit = 1000 * bank + b[1]; own.temp[0] = names ? P.name.put(P.firstPatch(), names[b[1]].slice(6)) : own.patch[b[1]].slice();
    },
  });
}

export const def = {
  simulate, fromDocs: true,
  coverage: 'Edits the HPD-15\'s patches, patch chains and system as you change them. Built from its manual, not checked on a unit. User patterns are only saved and sent back.',
  sysex: { manufacturer: [0x41], model: M.model, deviceIdDefault: 0x10 }, defaultChannel: 9, identity: { family: [0x2e, 0x01] },
  gapAfter: (raw) => (!M.isOwn(raw) || M.isRequest(raw) ? 0 : 45), // the manual: at least 40 ms between two packets
  unitSetup: [
    { name: 'Device ID', value: '17', where: 'SYSTEM, PARAMETER to MIDI', need: 'reading and storing.', required: true, more: 'Another number works too: set it on the Connect page, counted from 0 (17 is 16).' },
    { name: 'Seq Sync', value: 'Int', where: 'SYSTEM, PARAMETER to UTILITY', need: 'receiving whole patches.', required: true, more: 'With another setting the sequencer can start, and the HPD-15 then takes no data.' },
    { name: 'Pad CH', value: '10', where: 'SYSTEM, PARAMETER to MIDI', need: 'Play: choosing a patch from the editor.', more: 'Another channel works too. The editor uses 10 until it has read the System page.' },
  ],
  ...lib, libraryItems,
  requests: [systemAll, U.step('temp', 0, { label: 'The patch that plays', seconds: 3 }), patterns], fullDump: [systemAll, ...patches, patterns],
  objects: [patch, chain, system],
  midiNotes: [
    'Each pad and controller sends its own note, set in the patch, on the channel of the pads. The same note plays it.',
    'Bank select 0 and a program change on that channel choose a patch: bank 1 user, banks 2 and 3 the presets.',
    'Do not switch the HPD-15 off while it receives patches: it can lose them.',
    'Two melody and two percussion parts play the patterns, each on a channel of its own.',
  ],
};
export default def;
export { P };
