// Roland DDR-30 Digital Drums (1985): 32 drum sets and their 48 drum sounds. Built from its owner's manual alone (roland-ddr30-model.js,
// docs/devices/roland-ddr30.md); nothing ran in an emulator or on hardware.
import * as P from './roland-ddr30-model.js';
import { toCommon, fromCommon, soundToCommon, soundFromCommon } from './roland-ddr30-translate.js';

const { upTo, VOICES, SOUNDS, SETS } = P, N = 'DDR-30', chan = (ctx) => (ctx?.channel ?? 0) & 15, raw = (r) => Uint8Array.from(r.raw ?? r);
const states = new WeakMap(), none = {};
/** The memory as far as it was read or written in this session, and the set last opened. */
function stateOf(x) { const key = x?.data ?? none; if (!states.has(key)) states.set(key, { mem: new P.Memory(), last: 0 }); return states.get(key); }
const same = (a, b) => !!a && a.every((x, i) => x === b[i]);

// ---------------------------------------------------------------- reading
async function read(api, v, n) {
  const r = await api.g.client.request(Uint8Array.from(P.ask(chan(api.ctx), v, n)), { match: (_m, m) => { const x = P.parse(m); return x?.op === 'all' && x.v === v; }, timeout: 1500 }), { data } = P.parse(raw(r)), { mem } = stateOf(api.ctx);
  if (v === null) mem.sets[n] = data; else mem.sounds[v][n] = data; return data;
}
async function openSet(api, n) {
  const st = stateOf(api.ctx), numbers = await read(api, null, n), out = [...numbers]; for (const v of upTo(VOICES)) out.push(...await read(api, v, numbers[v]));
  st.last = n; return Uint8Array.from(out);
}

// ---------------------------------------------------------------- pages
const KIT_PARAMS = upTo(VOICES).flatMap((v) => [
  { key: `${v}.sound`, label: 'Drum sound', group: P.G.voice, section: `v${v}`, offset: v, options: upTo(SOUNDS).map((n) => [n, P.soundNo(v, n)]), help: 'The unit loads the stored sound.' },
  ...P.settings(P.soundAt(v), `${v}.`, { section: `v${v}` }),
]);
const LAYOUT = { [P.G.gate]: { note: 'Gate 1 works on hard hits, gate 2 on every hit.' } };
const kitReplaces = (d, st) => upTo(VOICES).filter((v) => !same(st.mem.sounds[v][d[v]], P.soundOf(d, v)));
const kit = {
  key: 'kit', page: 'Drum sets', icon: '▦', label: 'Drum set', size: P.KIT, init: P.firstKit, name: () => '', params: KIT_PARAMS, cols: 2, groupInfo: LAYOUT, sections: upTo(VOICES).map((v) => ({ key: `v${v}`, label: P.NAMES[v] })), sectionLabel: 'Drum voice',
  note: 'A set plays six stored drum sounds. You hear a change at once; it is not stored.',
  fetch: (api) => openSet(api, stateOf(api.ctx).last),
  sendParam: (p, _v, d, ctx) => { const v = Number(p.key[0]); return p.offset < VOICES ? P.change(chan(ctx), null, v, d[v]) : P.change(chan(ctx), v, p.offset - P.soundAt(v), d[p.offset]); },
  /** After another sound was chosen the unit sends its settings. */
  receive: (m, d) => { const x = P.parse(m); if (x?.op !== 'all' || x.v === null) return null; const out = Uint8Array.from(d); out.set(x.data, P.soundAt(x.v)); return out; },
  sendAll: { label: `Send to ${N}`, title: 'Play this set; nothing is stored', memory: false, needs: 'sysex', build: (d, ctx) => P.inUse(d, chan(ctx)) },
  toSyx: (d, ctx) => P.inUse(d, chan(ctx)).flat(), fromSyx: (msgs) => { const m = P.gather(msgs); return m.sets.map((_, n) => m.kit(n)).find(Boolean) ?? m.inUse(); },
  slots: {
    label: 'Drum sets', banks: upTo(4).map((b) => [b, `Bank ${b + 1}`]), count: 8, slotLabel: (b, i) => P.setNo(8 * Number(b) + i), scannable: () => false, storeNeeds: 'sysex',
    recall: (b, i, ctx) => { const n = 8 * Number(b) + i; stateOf(ctx).last = n; return [0xc0 | chan(ctx), n]; },
    fetch: (api, b, i) => openSet(api, 8 * Number(b) + i),
    store: (b, i, ctx, d) => {
      const st = stateOf(ctx), n = 8 * Number(b) + i, ch = chan(ctx), out = [P.change(ch, null, ...upTo(VOICES).flatMap((v) => [v, d[v]]))]; for (const v of kitReplaces(d, st)) out.push(...P.storeSound(ch, v, d[v], P.soundOf(d, v)));
      out.push(P.store(ch, null, n)); for (const v of upTo(VOICES)) st.mem.sounds[v][d[v]] = P.soundOf(d, v); st.mem.sets[n] = d.slice(0, VOICES); st.last = n; return out;
    },
    storeQuestion: (b, i, ctx, d) => { const list = d ? kitReplaces(d, stateOf(ctx)).map((v) => P.soundNo(v, d[v])) : []; return `Store as drum set ${P.setNo(8 * Number(b) + i)}? This replaces the set${list.length ? ` and the drum sound${list.length > 1 ? 's' : ''} ${list.join(', ')}, which other sets may play too` : ''}.`; },
    note: 'Store writes the set and each drum sound that is not yet as stored.',
  },
  toCommon, fromCommon,
};
const SOUND_PARAMS = [{ key: 'voice', label: 'Drum voice', group: P.G.voice, offset: 0, options: P.NAMES.map((t, v) => [v, t]), help: 'The settings go to another voice, which has other source sounds.' }, ...P.settings(1)];
const sound = {
  key: 'sound', page: 'Drum sounds', icon: '◆', label: 'Drum sound', size: P.ONE, init: () => P.firstSound(0), name: () => '', params: SOUND_PARAMS, cols: 2, groupInfo: LAYOUT, autoLoad: false, fetchOnOpen: false,
  note: 'One of the 48 stored drum sounds. It takes the place of that voice in the set now playing.',
  fetch: async (api) => { const { sound: d } = api.g.objectData ?? {}, v = d?.[0] ?? 0, st = stateOf(api.ctx); return Uint8Array.from([v, ...await read(api, v, st.sound?.v === v ? st.sound.n : 0)]); },
  sendParam: (p, _v, d, ctx) => (p.offset ? P.change(chan(ctx), d[0], p.offset - 1, d[p.offset]) : P.all(chan(ctx), d[0], d.slice(1))),
  sendAll: { label: `Send to ${N}`, title: 'Play this sound in the set now playing; nothing is stored', memory: false, needs: 'sysex', build: (d, ctx) => [P.all(chan(ctx), d[0], d.slice(1))] },
  toSyx: (d, ctx) => P.all(chan(ctx), d[0], d.slice(1)), fromSyx: (msgs) => { for (const m of msgs) { const x = P.parse(m); if (x?.op === 'all' && x.v !== null) return Uint8Array.from([x.v, ...x.data]); } return null; },
  slots: {
    label: 'Drum sounds', banks: P.NAMES.map((t, v) => [v, t]), count: SOUNDS, slotLabel: (b, i) => P.soundNo(Number(b), i), scannable: () => false, storeNeeds: 'sysex',
    fetch: async (api, b, i) => { const v = Number(b), data = await read(api, v, i); stateOf(api.ctx).sound = { v, n: i }; return Uint8Array.from([v, ...data]); },
    store: (b, i, ctx, d) => { const v = Number(b), data = d.slice(1); stateOf(ctx).mem.sounds[v][i] = data; return P.storeSound(chan(ctx), v, i, data); },
    storeQuestion: (b, i) => `Store as drum sound ${P.soundNo(Number(b), i)}? Every drum set that plays it changes too.`,
    note: 'To copy a sound, edit it, then store it in another place.',
  },
  toCommon: soundToCommon, fromCommon: soundFromCommon,
};

// ---------------------------------------------------------------- dumps and the library
const step = (v, n) => ({
  label: v === null ? `Drum set ${P.setNo(n)}` : `Drum sound ${P.soundNo(v, n)}`, entry: v === null ? 'Drum sets' : 'Drum sounds', seconds: 0.1, timeout: 1500, retry: 1, expect: 1, bytes: (ctx) => P.ask(chan(ctx), v, n),
  record: () => true, accept: (m) => { const x = P.parse(m); return x?.op === 'all' && x.v === v; },
});
const describe = (r) => {
  if (!P.isOwn(r)) return null; const x = P.parse(r), what = (y) => (y.n === undefined ? (y.v === null ? 'drum set' : `drum sound ${P.SHORT[y.v]}`) : y.v === null ? `drum set ${P.setNo(y.n)}` : `drum sound ${P.soundNo(y.v, y.n)}`); if (!x) return `${N} data (not in its manual, or damaged)`;
  return `${N} ${{ ask: () => `request: ${what(x)}`, store: () => `store as ${what(x)}`, all: () => `${what(x)}, all settings`, change: () => `${what(x)}, ${x.pairs.length === 1 ? 'one setting' : `${x.pairs.length} settings`}`, block: () => `memory, ${x.k < VOICES ? `drum sounds ${P.SHORT[x.k]}` : 'drum sets'}`, hand: () => x.text }[x.op]()}`;
};
/** Every set with its six sounds; then the sounds that no set plays, and sets whose sounds are not there. */
function libraryItems(msgs) {
  const m = P.gather(msgs), items = [], used = new Set(), one = (d) => Uint8Array.from(d);
  m.sets.forEach((s, n) => {
    if (!s) return; const d = m.kit(n), label = `Drum set ${P.setNo(n)}`; if (!d) { items.push({ key: `set${n}`, label: `${label}, without its sounds`, name: '', object: null, data: one(s), msgs: P.storeSet(0, n, s).map(one) }); return; }
    s.forEach((k, v) => used.add(`${v}.${k}`)); items.push({ key: `set${n}`, label, name: '', object: 'kit', data: d, msgs: [...upTo(VOICES).flatMap((v) => P.storeSound(0, v, s[v], P.soundOf(d, v))), ...P.storeSet(0, n, s)].map(one) });
  });
  m.sounds.forEach((l, v) => l.forEach((d, n) => { if (d && !used.has(`${v}.${n}`)) items.push({ key: `sound${v}.${n}`, label: `Drum sound ${P.soundNo(v, n)}`, name: '', object: 'sound', data: one([v, ...d]), msgs: P.storeSound(0, v, n, d).map(one) }); }));
  if (m.placed) return items;
  const now = m.inUse(); if (now) return [{ key: 'now', label: 'Drum set in use', name: '', object: 'kit', data: now, msgs: P.inUse(now, 0).map(one) }];
  m.now.sounds.forEach((d, v) => { if (d) items.push({ key: `now${v}`, label: `Drum sound (${P.NAMES[v]})`, name: '', object: 'sound', data: one([v, ...d]), msgs: [one(P.all(0, v, d))] }); }); return items;
}
const places = (msgs) => { const m = P.gather(msgs); return { m, sounds: m.sounds.flat().filter(Boolean).length, sets: m.sets.filter(Boolean).length }; };

function simulate() {
  const mem = new P.Memory(), use = { set: Array(VOICES).fill(0), sounds: [] }, put = (v, n) => { use.set[v] = n; use.sounds[v] = mem.sounds[v][n].slice(); };
  for (const v of upTo(VOICES)) for (const n of upTo(SOUNDS)) { const d = P.firstSound(v).slice(1); d[0] = n & 3; d[1] = 60 + 4 * n; d[2] = 30 + 8 * n; d[10] = 24 - n + 2 * v; d[11] = n > 3 ? 40 : 0; mem.sounds[v][n] = P.tidy(d); }
  for (const n of upTo(SETS)) mem.sets[n] = Uint8Array.from({ length: VOICES }, (_, v) => (n + (n >> 3) * v) & 7);
  const load = (n) => mem.sets[n].forEach((k, v) => put(v, k)); load(0);
  return {
    memory: mem, use,
    handle(r) {
      const b = Uint8Array.from(r); if ((b[0] & 0xf0) === 0xc0) { load(b[1] & 31); return []; } const x = P.parse(b); if (!x) return []; const ch = b[3], out = (...l) => l.map((m) => Uint8Array.from(m));
      if (x.op === 'ask') { if (x.v === null) { load(x.n); return out(P.all(ch, null, use.set)); } put(x.v, x.n); return out(P.all(ch, x.v, use.sounds[x.v])); }
      if (x.op === 'store') { if (x.v === null) mem.sets[x.n] = Uint8Array.from(use.set); else { mem.sounds[x.v][x.n] = use.sounds[x.v].slice(); use.set[x.v] = x.n; } return []; }
      if (x.op === 'all') { if (x.v !== null) use.sounds[x.v] = x.data; return []; }
      if (x.op === 'change') { if (x.v !== null) { for (const [k, y] of x.pairs) use.sounds[x.v][k] = y; return []; } for (const [v, n] of x.pairs) put(v, n); return out(...x.pairs.map(([v]) => P.all(ch, v, use.sounds[v]))); }
      return [];
    },
  };
}

export const def = {
  simulate, fromDocs: true,
  coverage: 'Edits all settings of the 48 drum sounds and the 32 drum sets as they sound, reads and stores them. Built from its manual, not checked on a unit. Pad sensitivity and MIDI settings do not go over MIDI.',
  sysex: { manufacturer: [0x41] }, deviceId: false, identity: false,
  gapAfter: (b) => { const x = P.parse(b); return !x ? ((b[0] & 0xf0) === 0xc0 ? 50 : 0) : x.op === 'store' ? 100 : x.op === 'change' && x.v === null ? 40 + 20 * x.pairs.length : 20; },
  unitSetup: [
    { name: 'MIDI CHANNEL', value: 'The MIDI channel selected here', where: 'MIDI button, then the Forward button', need: 'all reading and changes.', required: true },
  ],
  isOwn: P.isOwn, isRequest: (r) => P.parse(r)?.op === 'ask', recognise: (r) => { const x = P.parse(r); return !!x && x.op !== 'hand'; }, describe, libraryItems,
  fullDump: [...upTo(VOICES).flatMap((v) => upTo(SOUNDS).map((n) => step(v, n))), ...upTo(SETS).map((n) => step(null, n))],
  sendQuestion: (msgs) => { const { sounds, sets } = places(msgs), many = (n, w) => (n ? [`${n} ${w}${n === 1 ? '' : 's'}`] : []); return sounds + sets ? `This replaces ${[...many(sounds, 'drum sound'), ...many(sets, 'drum set')].join(' and ')} in the ${N}. Go on?` : null; },
  /** A dump holds requests and replies: it goes back as sounds and sets to store, for the channel of the unit. */
  tidySend: (msgs, ctx) => {
    const { m, sounds, sets } = places(msgs), ch = chan(ctx); if (!sounds && !sets) return msgs.filter((r) => !P.isOwn(r) || ['all', 'change'].includes(P.parse(r)?.op)).map((r) => (P.isOwn(r) ? Uint8Array.from(r, (x, i) => (i === 3 ? ch : x)) : r));
    const { mem } = stateOf(ctx), out = [];
    m.sounds.forEach((l, v) => l.forEach((d, n) => { if (d) { out.push(...P.storeSound(ch, v, n, d)); mem.sounds[v][n] = d; } })); m.sets.forEach((s, n) => { if (s) { out.push(...P.storeSet(ch, n, s)); mem.sets[n] = s; } });
    return [...msgs.filter((r) => !P.isOwn(r)), ...out.map((x) => Uint8Array.from(x))];
  },
  objects: [kit, sound],
  midiNotes: [
    'Program changes 1 to 32 choose the drum sets 11 to 48.', 'At first the voices play notes 36 (bass drum), 38 (snare drum), 43, 42, 41 and 40 (toms 1 to 4).',
    'With MIDI MIX on the unit can stop. Then hold its MIDI button until the display changes.', 'With a cartridge selected, reading and storing go to the cartridge.',
  ],
};
export default def;
export const _test = { stateOf, P };
