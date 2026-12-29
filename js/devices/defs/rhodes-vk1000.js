// Rhodes VK-1000 organ (Roland, 1991): 64 patches with their three tones, edited in the unit's temporary area. Built from its owner's manual alone
// (rhodes-vk1000-model.js, docs/devices/rhodes-vk-1000.md); nothing ran in an emulator or on hardware.
//
// The unit takes settings but answers no requests: it sends its memory when a dump is started on its panel. What came is kept for the session.
import { toast } from '../../core/ui/dom.js';
import * as P from './rhodes-vk1000-model.js';
import { toCommon, fromCommon } from './rhodes-vk1000-translate.js';

const { upTo, COUNT } = P, N = 'VK-1000', dev = (ctx) => (ctx?.deviceId ?? 16) & 31, chan = (ctx) => (ctx?.channel ?? 0) & 15, AREA = [1, 2];
const STEPS = 'WRITE, F4 (BACKUP), then F3 (INTERNAL to MIDI) for all, or F5 (TEMPORARY to MIDI) for the patch in use. ENTER';
const states = new WeakMap(), none = {}, bytes = (r) => Uint8Array.from(r.raw ?? r);
/** What the unit sent or was sent in this session. */
function stateOf(x) { const key = x?.data ?? none; if (!states.has(key)) states.set(key, P.memory()); return states.get(key); }
const recall = (area, n, ctx) => [0xc0 | chan(ctx), n + (area === 2 ? COUNT : 0)];
const redraw = (g) => { g.emit?.('names', 'patch'); g.emit?.('badge', 'patch'); };

// ---------------------------------------------------------------- the dump the panel starts
const heard = { g: null, off: null };
/** Keeps what the unit sends, whenever it comes. Called from def.status, as that runs when a connection opens. */
function follow(g) {
  if (heard.g === g) return; heard.off?.(); Object.assign(heard, { g, off: null }); if (!g?.transport?.on) return; let timer = null;
  const off = g.transport.on('sysex', (raw) => { if (stateOf(g.ctx).take(raw)) timer ??= setTimeout(() => { timer = null; redraw(g); }, 300); });
  heard.off = () => { off?.(); clearTimeout(timer); };
}
/** Waits for a dump: what came, once the internal memory is there or nothing came for a while. */
function listen(g, { first, start }) {
  return new Promise((resolve, reject) => {
    const got = P.memory(); let timer, off, some = false;
    const end = (done) => { clearTimeout(timer); off?.(); done(); };
    const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(() => (some ? resolve(got) : reject(new Error('Nothing came. Start the dump on the unit.')))), ms); };
    off = g.transport.on('sysex', (raw) => { if (!got.take(raw)) return; some = true; if (got.sound(0, 0)) end(() => resolve(got)); else wait(3000); });
    wait(first); start?.();
  });
}
async function fetchAll(api) {
  const { g } = api, sim = g.transport.sim; if (!sim) api.toast?.(`On the ${N}: ${STEPS}.`, '', 20000);
  const got = await listen(g, { first: sim ? 3000 : 90000, start: sim ? () => { sim.dump().forEach((m) => setTimeout(() => g.transport.emit('sysex', Uint8Array.from(m)), 1)); } : null }), st = stateOf(api.ctx);
  for (const o of got.all.values()) st.put(o, o.data.slice()); redraw(g);
  const used = got.sound(0, 0); if (used) return used;
  for (const area of AREA) for (const n of upTo(COUNT)) { const d = got.sound(area, n); if (d) { api.send(P.inUse(d, dev(api.ctx))); return d; } }
  throw new Error('No whole patch came. Start the dump again.');
}

// ---------------------------------------------------------------- the patch page
/** The settings; a tone number shows the name of the tone stored there once the memory was read. */
const PARAMS = P.PARAMS.map((p) => {
  const k = p.offset - P.SELECT; if (k < 0 || k > 2) return p;
  return { ...p, dynamic: (_d, ctx) => { const st = stateOf(ctx), t = upTo(COUNT).map((n) => st.tone(1, k, n)); return t.some(Boolean) ? { options: t.map((x, n) => [n, `${P.toneNo(k, n)}${x ? ` ${P.nameOfTone(x)}` : ''}`]) } : {}; } };
});
const sameTone = (st, d, area) => (k, n) => { const was = st.tone(area, k, n); return !!was && was.every((v, i) => v === d[P.toneAt(k) + i]); };
/** The tones a Store replaces, and how many other patches play them. */
function replaced(st, d, area, n) {
  const same = sameTone(st, d, area), list = upTo(3).filter((k) => !same(k, d[P.SELECT + k])).map((k) => ({ k, n: d[P.SELECT + k] }));
  const others = upTo(COUNT).filter((i) => { const p = i !== n && st.patch(area, i); return p && list.some((t) => p[P.SELECT + t.k] === t.n); }).length;
  return { list, others };
}
const sendTone = (d, k, ctx) => P.message(dev(ctx), P.place(0, k), d.slice(P.toneAt(k), P.toneAt(k) + P.TONE));
const area = (b) => (Number(b) === 1 ? 2 : 1);
const patch = {
  key: 'patch', page: 'Patch', icon: '♪', label: 'Patch', size: P.SIZE, init: () => P.first(), params: PARAMS, sections: P.SECTIONS, cols: 3,
  fetchOnOpen: false, readNeedsButton: 'start the dump on the unit', name: P.nameOf,
  nameField: [
    { ...P.nameAt(0), label: 'Name', help: 'Up to 12 characters' }, ...P.PARTS.map((t, k) => ({ ...P.nameAt(P.toneAt(k)), label: `${t} tone`, help: 'Up to 12 characters' })),
  ].map((f, i) => ({ ...f, send: (d, ctx) => (i ? sendTone(d, i - 1, ctx) : P.message(dev(ctx), 0, d.slice(0, P.NAME))) })),
  note: 'A patch plays three tones that are stored apart from it. Here you edit all four together, as the unit plays them.',
  fetch: fetchAll,
  // a new tone number may load that tone on the unit: the tone of the page goes out again after it
  sendParam: (p, _v, d, ctx) => {
    const k = p.offset - P.SELECT, one = P.message(dev(ctx), p.offset < P.PATCH ? p.offset : P.place(0, (p.offset - P.PATCH) >> 6) + (p.offset & 63), [d[p.offset]]);
    return k >= 0 && k < 3 ? [one, sendTone(d, k, ctx)] : [one];
  },
  sendAll: { label: 'Send to the unit', title: 'Play this patch on the unit; nothing is stored', memory: false, needs: 'sysex', build: (d, ctx) => P.inUse(d, dev(ctx)) },
  actions: [
    { label: 'Load tones', title: 'Bring the stored tones of the three tone numbers into this patch', run: async (api) => {
      const st = stateOf(api.ctx), d = Uint8Array.from(api.data), got = upTo(3).map((k) => st.tone(1, k, d[P.SELECT + k]));
      if (!got.some(Boolean)) { api.toast?.('Read the memory first: Get from device, then F3 on the unit.', 'warn', 8000); return; }
      got.forEach((t, k) => { if (t) d.set(t, P.toneAt(k)); }); await api.setData(d); api.send(P.inUse(d, dev(api.ctx)));
    } },
  ],
  toSyx: (d, ctx) => P.inUse(d, dev(ctx)),
  fromSyx: (msgs) => { const m = P.gather(msgs); for (const a of [0, 1, 2]) for (const n of upTo(a ? COUNT : 1)) { const d = m.sound(a, n); if (d) return d; } return null; },
  slots: {
    label: 'Patches', banks: [[0, 'Internal (A)'], [1, 'Card (B)']], count: COUNT, slotLabel: (b, i) => P.patchNo(area(b), i), name: P.nameOf, writable: (b) => Number(b) === 0, scannable: () => false, storeNeeds: 'sysex',
    names: (b, ctx) => { const st = stateOf(ctx), l = upTo(COUNT).map((i) => { const p = st.patch(area(b), i); return p ? P.nameOf(p) : null; }); return l.some((x) => x !== null) ? l : null; },
    recall: (b, i, ctx) => recall(area(b), i, ctx),
    fetch: async (api, b, i) => {
      const d = stateOf(api.ctx).sound(area(b), i); if (!d) throw new Error(`Click Get from device first and start the dump on the unit (${Number(b) ? 'F4, CARD to MIDI' : 'F3, INTERNAL to MIDI'}).`);
      api.send(P.inUse(d, dev(api.ctx))); return d;
    },
    store: (b, i, ctx, d) => { const st = stateOf(ctx), out = P.stored(d, 1, i, dev(ctx), sameTone(st, d, 1)); for (const m of out) st.take(m); return out; },
    storeQuestion: (_b, i, ctx, d) => {
      const st = stateOf(ctx), was = st.patch(1, i), { list, others } = d ? replaced(st, d, 1, i) : { list: [], others: 0 }, tones = d ? list.map((t) => P.toneNo(t.k, t.n)).join(', ') : 'its three tones';
      return `Store as patch ${P.patchNo(1, i)}? This replaces ${was ? `"${P.nameOf(was)}"` : 'the patch'}${tones ? ` and the tones ${tones}` : ''}.${!tones ? '' : others ? ` ${others} other patch${others === 1 ? '' : 'es'} play${others === 1 ? 's' : ''} them too.` : st.patch(1, i) ? '' : ' Other patches may play them too.'}`;
    },
    note: (b) => (Number(b) ? 'Patches on a card can be played, and read with CARD to MIDI on the unit.' : 'Store writes the patch, and its tones to their tone numbers (Parts).'),
  },
  toCommon, fromCommon,
};

// ---------------------------------------------------------------- library
const describeAt = (o) => (o.k < 0 ? (o.area ? `patch ${P.patchNo(o.area, o.n)}` : 'patch in use') : o.area ? `${P.PARTS[o.k]} tone ${P.toneNo(o.k, o.n)}${o.area === 2 ? ' (card)' : ''}` : `${P.PARTS[o.k]} tone in use`);
const describe = (raw) => { const b = bytes(raw); if (!P.isOwn(b)) return null; const p = P.parse(b), o = p && P.whereIs(p.at); return o ? `${N} ${describeAt(o)}` : `${N} data (not in its manual, or damaged)`; };
/** Every patch with its tones; then the tones that no patch of the dump plays. */
function libraryItems(msgs) {
  const m = P.gather(msgs), items = [], used = new Set(), D = 16;
  for (const a of [0, 1, 2]) for (const n of upTo(a ? COUNT : 1)) {
    const d = m.sound(a, n); if (!d) continue; if (a) upTo(3).forEach((k) => used.add(`${a} ${k} ${d[P.SELECT + k]}`));
    items.push({ key: `patch${a}.${n}`, label: a ? `Patch ${P.patchNo(a, n)}` : 'Patch in use', name: P.nameOf(d), object: 'patch', data: d, msgs: a ? P.stored(d, a, n, D) : P.inUse(d, D) });
  }
  for (const o of m.all.values()) if (o.k >= 0 && o.area && o.has.size === P.TONE && !used.has(`${o.area} ${o.k} ${o.n}`)) items.push({ key: `tone${o.area}.${o.k}.${o.n}`, label: describeAt(o), name: P.nameOfTone(o.data), object: null, data: o.data.slice(), msgs: [P.message(D, P.place(o.area, o.k, o.n), Array.from(o.data))] });
  return items;
}
function sendQuestion(msgs) {
  const all = [...P.gather(msgs).all.values()].filter((o) => o.area), patches = all.filter((o) => o.k < 0).length, tones = all.length - patches, many = (n, w, ws) => (n ? [`${n} ${n === 1 ? w : ws}`] : []);
  return all.length ? `This replaces ${[...many(patches, 'patch', 'patches'), ...many(tones, 'tone', 'tones')].join(' and ')} on the ${all.some((o) => o.area === 2) ? 'unit or its card' : 'unit'}. Go on?` : null;
}

// ---------------------------------------------------------------- demo unit
function simulate() {
  const at = (key) => P.PARAMS.find((p) => p.key === key).offset, make = (n, name, o) => { const d = P.first(name); for (const [k, v] of Object.entries(o)) d[at(k)] = v; d.fill(n, P.SELECT, P.SELECT + 3); return d; };
  const own = [['Demo Organ', {}], ['Demo Full', { 't0.bar4': 100, 't0.bar6': 75, 't0.bar9': 100, 'drive.on': 1, 'rotary.speed': 2 }], ['Demo Pipes', { 't0.source': 2, 'rotary.on': 0, 'reverb.on': 1 }], ['Demo E.Piano', { 't0.source': 5, 'rotary.type': 1 }]];
  const m = P.memory(), load = (n) => { const d = m.sound(1, n); if (d) for (const x of P.inUse(d, 16)) m.take(x); };
  for (const n of upTo(COUNT)) { const [name, o] = own[n % 4], d = make(n, n < 4 ? name : `${name.slice(0, 9)} ${n + 1}`, o); for (const x of P.stored(d, 1, n, 16)) m.take(x); } load(0);
  return {
    memory: m, sound: () => m.sound(0, 0),
    dump: () => [...[...m.all.values()].filter((o) => o.area === 1).sort((a, b) => a.k - b.k || a.n - b.n).map((o) => P.message(16, P.place(1, o.k, o.n), Array.from(o.data))), ...P.inUse(m.sound(0, 0), 16)],
    handle(raw) { const b = Uint8Array.from(raw); if ((b[0] & 0xf0) === 0xc0) { if (b[1] < COUNT) load(b[1]); return []; } if (b[0] !== 0xf0) return []; return P.isOwn(b) && b[2] === 16 && m.take(b) ? [] : null; },
  };
}

export const def = {
  simulate, fromDocs: true,
  coverage: 'Edits a patch with its three tones as it sounds now, plays and stores the 64 patches. The unit sends its memory only when you start the dump on its panel. Built from its manual, not checked on a unit.',
  sysex: { manufacturer: [0x41], model: P.MODEL, deviceIdDefault: 16 }, identity: false,
  gapAfter: (b) => (b[0] === 0xf0 ? 30 : (b[0] & 0xf0) === 0xc0 ? 100 : 0),
  unitSetup: [
    { name: 'Rx Exclusive', value: 'On', where: 'SYSTEM SETTING, MIDI', need: 'editing and storing.', required: true },
    { name: 'Unit Number', value: '17', where: 'SYSTEM SETTING, MIDI', need: 'editing and storing.', required: true, more: 'With another number, set the device ID on the Connect page to it, less 1.' },
    { name: 'Rx Pgm.Chg', value: 'On', where: 'SYSTEM SETTING, MIDI', need: 'choosing patches from the list.' },
    { name: 'Control CH', value: 'The MIDI channel selected here', where: 'SYSTEM SETTING, MIDI', need: 'choosing patches from the list.' },
  ],
  status: (g) => { follow(g); return []; },
  isOwn: P.isOwn, isRequest: () => false, recognise: (raw) => { const p = P.parse(raw); return !!p && !!P.whereIs(p.at); },
  panelDump: { text: 'WRITE, F4 (BACKUP), F3 (INTERNAL to MIDI), ENTER', quiet: 4000 },
  describe, libraryItems, sendQuestion,
  /** Only whole, known data goes to the memory. */
  tidySend: (msgs, ctx) => {
    const ok = msgs.filter((m) => !P.isOwn(m) || (P.parse(m) && P.whereIs(P.parse(m).at))); if (ok.length < msgs.length) toast(`${msgs.length - ok.length} message(s) left out: damaged or not in the manual.`, 'warn', 8000);
    const st = stateOf(ctx); for (const m of ok) if (P.isOwn(m)) st.take(m); return ok;
  },
  objects: [patch],
  midiNotes: ['The patch numbers 1 to 64 are A11 to A88, 65 to 128 are B11 to B88 on a card, on the control channel.', 'On the channel of a part a program change chooses its tone.', 'It makes no sound while it takes a dump.'],
};
export default def;
export const _test = { stateOf, follow, P };
