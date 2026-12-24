// Kurzweil KSP8 (2001 effects processor, OS 1.90 with objects 1.50) and its RSP8 remote control: studios (eight inputs, eight effects
// buses, eight outputs), chains of up to eight effects, FX presets, the Master settings and the remote's. What the pages hold comes
// from the unit's own operating system (kurzweil-ksp8-data.js, -fx.js, written by tools/ksp8/build.py); see docs/devices/kurzweil-ksp8.md.
//
// Presets, chains, Master and remote settings are changed in the unit's memory by LOAD messages of the bytes that differ. The studio
// that plays is held open by the unit: it takes no LOAD or WRITE for it, so a studio is stored while another one plays, then chosen.

import { toast } from '../../core/ui/dom.js';
import { blockChain } from './fx-blocks.js';
import { NAMES, LISTS } from './kurzweil-ksp8-data.js';
import { FX } from './kurzweil-ksp8-fx.js';
import * as M from './kurzweil-ksp8-model.js';
import * as P from './kurzweil-ksp8-params.js';
import { toCommon, fromCommon } from './kurzweil-ksp8-translate.js';

const { MSG, T, HEAD, build, parse, range, u16, put16, nameOf, slotId, slotsIn } = M;
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const KINDS = {
  studio: { type: T.STUDIO, label: 'Studio', many: 'Studios', init: M.newStudio },
  chain: { type: T.CHAIN, label: 'Chain', many: 'Chains', init: M.newChain },
  preset: { type: T.PRESET, label: 'FX Preset', many: 'FX Presets', init: () => M.newPreset() },
  master: { type: T.SYSTEM, id: M.MASTER_ID, label: 'Master', many: 'Master', init: M.newMaster },
  remote: { type: T.SYSTEM, id: M.REMOTE_ID, label: 'Remote control', many: 'Remote control', init: M.newRemote },
};
const REFUSED = { 1: 'it is open in the unit: it plays, or its page is shown.', 2: 'it arrived damaged.', 3: 'the unit has no such ID.', 4: 'the unit does not have it.', 5: 'its memory is full.' };
const typeText = (type, id) => { const k = M.kindOf(type, id); return k ? KINDS[k].label : { 143: 'FX Algorithm', 144: 'mixer block', 114: 'LFO shape table', 115: 'FUN table' }[type] ?? `object type ${type}`; };
const dev = (ctx) => (ctx?.deviceId ?? 0) & 127;
const read = (raw) => parse(raw);
const isWrite = (raw) => M.isKsp8(raw) && raw[4] === MSG.WRITE;

// ------------------------------------------------------------------ messages
/** channel: the studio channel, as the Master settings say (9 on a new unit). */
const state = { channel: 8, live: {} };
const write = (kind, id, d, ctx) => build.write(dev(ctx), KINDS[kind].type, id, 0, KINDS[kind].id ? '' : nameOf(d), M.toBytes(d));
/** What a WRITE message holds: {kind, id, name, data}, or null when it is none, or one no page shows. */
function decode(raw) {
  const m = isWrite(raw) ? read(raw) : null, kind = m && M.kindOf(m.type, m.id);
  if (!kind || !m.checksumOk) return null;
  const data = M.toData(kind, m.data, KINDS[kind].id ? KINDS[kind].label : m.objName, m.id);
  return data ? { kind, id: m.id, name: m.objName, data } : null;
}
const choose = (id) => [[0xb0 | state.channel, 0, 0], [0xb0 | state.channel, 32, Math.floor(id / 100)], [0xc0 | state.channel, id % 100]];
/** Stores a studio and plays it. The one that plays is locked, so another is chosen first. Loading a byte of the Master settings makes the
 *  unit look for them again: OS 1.90 keeps their old address when storing moves them in its memory. */
const REST = 99, UNUSED = 909;
const storeStudio = (id, d, ctx) => [...choose(id === REST ? REST - 1 : REST), write('studio', id, d, ctx), build.load(dev(ctx), T.SYSTEM, M.MASTER_ID, UNUSED, [0]), ...choose(id)];
const store = (kind, id, d, ctx) => (kind === 'studio' ? storeStudio(id, d, ctx) : [write(kind, id, d, ctx), build.load(dev(ctx), T.SYSTEM, M.MASTER_ID, UNUSED, [0])]);
/** The unit fades a studio out and in: what comes meanwhile is refused. */
export const gapAfter = (bytes) => ((bytes[0] & 0xf0) === 0xc0 ? 700 : 0);

// ------------------------------------------------------------------ live: which object of the unit's memory each page holds
function setLive(kind, id, d, ram = true) {
  state.live[kind] = { id, ram, d: Uint8Array.from(d), form: M.toBytes(d), sent: new Map() };
  M.learn(kind, id, d);
  if (kind === 'master' && d[HEAD + 0x30]) state.channel = d[HEAD + 0x30] - 1;
}
/** True while the page holds what the unit does. */
const isLive = (kind, d) => { const L = state.live[kind]; return !!L?.ram && same(L.d, d); };
/** The messages that bring the unit's object from what it holds to d; key: what waits in the queue under it is replaced by these. */
function changes(kind, d, ctx, key) {
  const L = state.live[kind], form = M.toBytes(d), old = L.form, sent = L.sent.get(key) ?? new Set(), type = KINDS[kind].type;
  L.sent.set(key, sent); L.d = Uint8Array.from(d); L.form = form; M.learn(kind, L.id, d);
  if (kind === 'master' && d[HEAD + 0x30]) state.channel = d[HEAD + 0x30] - 1;
  if (!old || old.length !== form.length || sent.has('all')) { sent.add('all'); return [write(kind, L.id, d, ctx)]; }
  form.forEach((v, i) => { if (v !== old[i]) sent.add(i); });
  const at = [...sent].sort((a, b) => a - b), out = [];
  for (let i = 0; i < at.length;) { let j = i; while (j + 1 < at.length && at[j + 1] - at[j] <= 8) j++; out.push(build.load(dev(ctx), type, L.id, at[i], form.subarray(at[i], at[j] + 1))); i = j + 1; }
  return out;
}
const sendParam = (kind) => (p, v, d, ctx) => {
  const L = state.live[kind];
  if (p.view || !L?.ram || kind === 'studio') return [];
  const before = Uint8Array.from(L.d);
  p.set(before, v);
  return same(before, d) ? changes(kind, d, ctx, p.key) : []; // anything else is another object than the unit's
};
const sendName = (kind) => (d, ctx) => {
  const L = state.live[kind];
  if (!L?.ram || kind === 'studio') return null;
  const before = Uint8Array.from(L.d); before.set(d.subarray(0, 17), 0);
  if (!same(before, d)) return null;
  L.d = before; M.learn(kind, L.id, d);
  return [build.change(dev(ctx), KINDS[kind].type, L.id, 0, nameOf(d))];
};
/** Change the shown object as a whole: into the editor and, while it is live, to the unit. */
function apply(api, kind, d) {
  const on = isLive(kind, api.data) && kind !== 'studio';
  api.setData(d);
  if (on) api.send(changes(kind, d, api.ctx, 'whole'), `${kind}:whole`);
}

// ------------------------------------------------------------------ reading
const waitFor = (size) => 2500 + Math.ceil(size / 2);
const ask = (api, bytes, match, timeout) => api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => M.isKsp8(raw) && match(read(raw)), timeout }).then((r) => read(r.raw ?? r));
async function readFrom(api, kind, id) {
  const { type, label } = KINDS[kind], info = KINDS[kind].id ? { size: M.LENGTH[kind], inRam: true } : await ask(api, build.dir(dev(api.ctx), type, id), (m) => m?.msg === MSG.INFO && m.type === type && m.id === id, 2500);
  if (!info.size) throw new Error(`The KSP8 has no ${label} ${id}.`);
  const m = await ask(api, build.read(dev(api.ctx), type, id), (x) => (x?.msg === MSG.WRITE || x?.msg === MSG.DNAK) && x.type === type && x.id === id, waitFor(info.size + 1000));
  if (m.msg === MSG.DNAK) throw new Error(`${label} ${id} was not sent: ${REFUSED[m.code] ?? m.reason}`);
  if (!m.checksumOk) throw new Error('The reply arrived damaged. Try again.');
  const d = M.toData(kind, m.data, KINDS[kind].id ? label : m.objName, id);
  if (!d) throw new Error(`${label} ${id} is not laid out as this editor knows it.`);
  return { d, ram: info.inRam };
}
/** The studio channel, from the Master settings. */
async function learnChannel(api) {
  try {
    const m = await ask(api, build.dump(dev(api.ctx), T.SYSTEM, M.MASTER_ID, 0x30, 1), (x) => x?.msg === MSG.LOAD && x.type === T.SYSTEM && x.id === M.MASTER_ID, 1500);
    if (m.data[0]) state.channel = m.data[0] - 1; else toast('The KSP8\'s Studio Channel is None: it takes no program changes. Set it on the Master page.', 'warn', 8000);
  } catch { /* the channel stays as known */ }
}
/** Reads the chains and FX presets an object plays, those not met yet: their names and values label its quick pages and FXMods. */
async function readPlayed(api, kind, d, again = false) {
  const wanted = (k, id) => id && (again || !(k === 'chain' ? M.chainData(id) : M.presetData(id)));
  const get = async (k, id) => { if (!wanted(k, id)) return; try { const x = await readFrom(api, k, id); M.learn(k, id, x.d); } catch { /* it is missing in the unit: factory chain 43 names such a preset */ } };
  const presetsOf = async (c) => { for (const i of range(0, M.boxesOf(c))) await get('preset', u16(c, M.boxAt(i))); };
  if (kind === 'chain') { await presetsOf(d); return; }
  for (const b of range(0, 8).filter((x) => M.isBusHead(d, x))) {
    const { preset, id } = M.playing(d, b);
    if (preset) await get('preset', id); else { await get('chain', id); const c = M.chainData(id); if (c) await presetsOf(c); }
  }
}
async function fetchId(api, kind, id) {
  if (kind === 'studio') await learnChannel(api);
  const { d, ram } = await readFrom(api, kind, id);
  if (kind === 'studio' || kind === 'chain') await readPlayed(api, kind, d);
  setLive(kind, id, d, ram);
  if (kind === 'studio') { P.view.bus = 0; api.send(choose(id)); }
  api.g.emit?.('badge', kind);
  return d;
}
const names = async (api, kind, bank, onName) => {
  const { type } = KINDS[kind], got = new Map();
  const r = await api.g.client.request(build.dirBank(dev(api.ctx), type, bank, false), { collect: (_m, raw) => read(raw)?.msg === MSG.INFO, match: (_m, raw) => { const m = read(raw); return m?.msg === MSG.ENDOFBANK && m.type === type; }, quiet: 3000, resolveOnQuiet: true, timeout: 4000 });
  for (const x of r.messages || []) { const m = read(x.raw ?? x); if (m.type === type) got.set(M.slotOf(m.id)[1], m.objName); }
  for (let i = 0; i < slotsIn(bank); i++) onName(i, got.get(i) ?? '(empty)');
};
/** The bytes of a studio the unit keeps for itself: where its DSP units went. */
const settled = (kind, bytes) => { const b = Uint8Array.from(bytes); if (kind === 'studio') range(0, 8).forEach((n) => b.fill(0, M.busAt(n) - HEAD + 0x0c, M.busAt(n) - HEAD + 0x1c)); return b; };
async function holds(api, kind, id, d) {
  try { return same(settled(kind, M.toBytes((await readFrom(api, kind, id)).d)), settled(kind, M.toBytes(d))); } catch (e) { if (/has no|not laid out/.test(e.message)) return false; throw e; }
}
const slots = (kind) => {
  const { type, label: word, many } = KINDS[kind];
  return {
    label: many, banks: range(0, 10).map((b) => [b, `${slotId(b, 0)}-${slotId(b, slotsIn(b) - 1)}`]), count: slotsIn, slotLabel: (bank, i) => String(slotId(bank, i)), name: nameOf,
    scanBank: (api, bank, onName) => names(api, kind, bank, onName),
    fetch: (api, bank, i) => fetchId(api, kind, slotId(bank, i)),
    ...(kind === 'studio' ? { recall: (bank, i) => choose(slotId(bank, i)) } : {}),
    store: (bank, i, ctx, d) => { const id = slotId(bank, i), out = store(kind, id, d, ctx); setLive(kind, id, d); return out; },
    stored: (api, bank, i, d) => holds(api, kind, slotId(bank, i), d),
    storeQuestion: (bank, i, ctx) => { const id = slotId(bank, i), n = P.nameFor(kind, id, ctx); return `Store as ${word} ${id}${kind === 'studio' ? ' and play it' : ''}? ${n ? `This replaces "${n}"${NAMES[kind][id] !== undefined ? '; deleting it on the unit brings the factory\'s own back' : ''}.` : 'The place is free.'}`; },
    note: { studio: 'Edit reads the studio and plays it. Store writes it and plays it.', chain: 'One in RAM is changed as you edit; a factory one only here, until you store it.', preset: 'One in RAM is changed as you edit; a factory one only here, until you store it.' }[kind],
    type,
  };
};
const receive = (kind) => (raw) => {
  const m = M.isKsp8(raw) && raw[4] === MSG.DNAK ? read(raw) : null, L = state.live[kind];
  if (!m || !L || m.type !== KINDS[kind].type || m.id !== L.id) return null;
  L.form = null; // what the unit holds is not known any more: the next change sends it all
  toast(`${typeText(m.type, m.id)} ${m.id} was not changed: ${REFUSED[m.code] ?? m.reason}`, 'warn', 8000);
  return null;
};
const badge = (kind) => (g) => {
  const d = g.objectData?.[kind], L = state.live[kind];
  if (!d) return null;
  if (kind === 'studio') return L && same(L.d, d) ? { text: `As stored: ${L.id}`, kind: 'live', title: 'The unit plays what is shown here' } : { text: 'Not played yet', kind: 'warn', title: 'Store and play brings these changes to the unit' };
  if (isLive(kind, d)) return { text: KINDS[kind].id ? 'Live' : `Live: ${L.id}`, kind: 'live', title: 'Changes go to the unit\'s memory as you make them' };
  return { text: 'Only here', kind: 'warn', title: L && !L.ram && same(L.d, d) ? 'A factory one: store it to an ID to hear changes' : 'Store it to an ID to hear it' };
};
const common = (kind) => {
  const { label, init, id } = KINDS[kind];
  return {
    key: kind, label, size: HEAD + M.LENGTH[kind], init, cols: 3, sendParam: sendParam(kind), receive: receive(kind), badge: badge(kind),
    match: (raw) => decode(raw)?.kind === kind, decode: (raw) => decode(raw).data,
    toSyx: (d, ctx) => write(kind, id ?? (M.idOf(d) || 200), d, ctx),
    fromSyx: (msgs) => { for (const m of msgs) { const x = decode(m); if (x?.kind === kind) return x.data; } return null; },
    ...(id ? { fetch: async (api) => { const { d } = await readFrom(api, kind, id); setLive(kind, id, d); return d; }, mainlib: false } : {
      name: nameOf, setName: M.setName, nameField: { ...M.NAME, get: nameOf, set: M.setName, send: sendName(kind) }, slots: slots(kind),
      toCommon: toCommon(kind), fromCommon: fromCommon(kind, init), patchKinds: ['effect'], category: () => 'none',
    }),
  };
};
const LOCAL = 'What is here is not in the unit\'s memory: Edit one of its own, or store this one, and changes are heard as you make them.';
const initAction = (kind) => ({ label: 'Init', title: `A new ${KINDS[kind].label} into the editor`, run: async (api) => { P.view.bus = 0; api.setData(KINDS[kind].init()); } });

// ------------------------------------------------------------------ the signal path, drawn
const nameOfId = (kind, id, ctx) => (id ? `${id} ${P.nameFor(kind, id, ctx) ?? ''}`.trim() : 'no effect');
const outText = (n) => (n === 4 ? 'Out 5 / AES L' : n === 5 ? 'Out 6 / AES R' : `Out ${n + 1}`);
/** The outputs that carry one of these buses, from a source (1 PreFX, 2 PostFX, 3 Mix). */
const outsOf = (d, source, buses) => range(0, 8).filter((n) => d[M.outputAt(n)] === source && buses.includes(d[M.outputAt(n) + 1])).map(outText);
export function pathOf(d, b, ctx) {
  const w = M.busWidth(d, b), mine = range(b, w), ins = [], mix = new Set();
  for (const i of range(0, 8)) { if (!M.isInputHead(d, i)) continue; const iw = M.inputWidth(d, i); if ([0, 1].some((k) => M.reaches(iw, d[M.sendAt.fx(i, k)]).some((x) => mine.includes(x)))) ins.push(P.inputText(d, i)); }
  const { preset, id } = M.playing(d, b), c = preset ? null : M.chainData(id), blocks = [{ label: ins.length ? ins.join(', ') : 'No input', sub: ins.length ? 'inputs' : 'nothing sent here' }];
  if (preset || !c) blocks.push({ label: P.busText(d, b), sub: nameOfId(preset ? 'preset' : 'chain', id, ctx) });
  else range(0, M.boxesOf(c)).forEach((n) => blocks.push({ label: `${P.busText(d, b)} box ${n + 1}`, sub: nameOfId('preset', u16(c, M.boxAt(n)), ctx) }));
  for (const k of [0, 1]) for (const x of M.reaches(w, d[M.sendAt.mix(b, k)])) mix.add(x);
  const post = outsOf(d, 2, mine), mixed = outsOf(d, 3, [...mix]);
  if (post.length) blocks.push({ label: post.length > 2 ? `${post.length} outputs` : post.join(', '), sub: 'after the effect' });
  if (mixed.length) blocks.push({ label: mixed.length > 2 ? `${mixed.length} outputs` : mixed.join(', '), sub: 'through the mix' });
  if (!post.length && !mixed.length) blocks.push({ label: 'No output', sub: 'not heard' });
  return blocks;
}
const count = (n) => `${n} DSP unit${n > 1 ? 's' : ''}`;
function drawPath({ data: d, ctx }) {
  const box = document.createElement('div'), only = P.view.path ?? -1;
  box.className = 'row'; box.style.alignItems = 'flex-start'; box.style.gap = '1.5rem';
  for (const b of range(0, 8)) {
    if (!M.isBusHead(d, b) || (only >= 0 && M.busHead(d, only) !== b)) continue;
    const part = document.createElement('div'), t = document.createElement('div'), units = M.playing(d, b).units;
    t.className = 'small muted'; t.textContent = `${P.busText(d, b)}, ${P.widthText(M.busWidth(d, b)).toLowerCase()}${units ? `, ${count(units)}` : ''}${M.room(d).silent.includes(b) ? ', no room' : ''}`;
    part.append(t, blockChain(pathOf(d, b, ctx), { perRow: 2, w: 86 })); box.append(part);
  }
  return box;
}
const unitsNote = (d) => { const { used, silent, all } = M.room(d); return `DSP units: ${used} of ${M.DSP}${all ? '' : ', without effects not read yet'}.${silent.length ? ` No room, silent: ${silent.map((b) => P.busText(d, b)).join(', ')}.` : ''}`; };
const busNote = (b) => (d) => { const w = M.busWidth(d, b), u = M.playing(d, b).units; return M.isBusHead(d, b) ? `${P.busText(d, b)}, ${P.widthText(w).toLowerCase()}${u ? `, ${count(u)}` : ''}.` : `Part of ${P.busText(d, M.busHead(d, b))}.`; };
const inputNote = (i) => (d) => (M.inputWidth(d, i) === 1 ? '' : M.isInputHead(d, i) ? `${P.inputText(d, i)}, ${P.widthText(M.inputWidth(d, i)).toLowerCase()}: one EQ and one set of sends.` : `Part of ${P.inputText(d, M.inputHead(d, i))}.`);

// ------------------------------------------------------------------ what a page does besides
const refill = (kind) => ({
  label: 'Fill quick pages', title: kind === 'chain' ? 'Reads the FX presets and gives each quick page its effect\'s own settings and values' : 'Reads the effect of the bus shown under Quick pages and gives them its own settings and values', run: async (api) => {
    await readPlayed(api, kind, api.data, true);
    const d = Uint8Array.from(api.data);
    if (kind === 'chain') range(0, M.boxesOf(d)).forEach((i) => M.quickFrom(d, M.chainQuick(i), u16(d, M.boxAt(i))));
    else { const b = M.busHead(d, P.view.bus); P.playOn(d, b, u16(d, M.busAt(b))); }
    apply(api, kind, d);
  },
});
const boxAction = (label, title, change) => ({ label, title, run: async (api) => { const d = Uint8Array.from(api.data); const why = await change(api, d); if (why === null) return; if (why) { toast(why, 'warn'); return; } apply(api, 'chain', d); } });
const askBox = async (api, title, n) => { const r = await api.form(title, [{ key: 'n', label: 'Box', value: 0, type: 'select', options: range(0, n).map((i) => [i, `Box ${i + 1}: ${nameOfId('preset', u16(api.data, M.boxAt(i)), api.ctx)}`]) }]); return r ? Number(r.n) : null; };
const chainActions = [
  boxAction('Add box', 'An empty box at the end of the chain', async (_api, d) => (M.insertBox(d, M.boxesOf(d)) ? '' : 'A chain has eight boxes at most.')),
  boxAction('Insert box', 'An empty box before another one', async (api, d) => { if (M.boxesOf(d) >= 8) return 'A chain has eight boxes at most.'; const i = await askBox(api, 'Insert before', M.boxesOf(d)); return i === null ? null : M.insertBox(d, i) ? '' : 'No room.'; }),
  boxAction('Remove box', 'Takes a box out; its FXMods go with it', async (api, d) => { if (M.boxesOf(d) < 2) return 'A chain keeps at least one box.'; const i = await askBox(api, 'Remove', M.boxesOf(d)); return i === null ? null : M.removeBox(d, i) ? '' : 'It stays.'; }),
];
const playId = (d) => (state.live.studio && nameOf(state.live.studio.d) === nameOf(d) ? state.live.studio.id : M.idOf(d) || 200);

// ------------------------------------------------------------------ dumps, the demo unit
const bankStep = (kind, bank) => {
  const { type, many } = KINDS[kind], entry = `${many} ${slotId(bank, 0)}-${slotId(bank, slotsIn(bank) - 1)}`;
  return {
    label: entry, entry, bytes: (ctx) => build.readBank(dev(ctx), type, bank, undefined, true), silentOk: true, accept: (raw) => isWrite(raw) && read(raw).type === type,
    end: (raw) => { const m = read(raw); return m?.msg === MSG.ENDOFBANK && m.type === type; }, expect: () => false, timeout: 8000, seconds: kind === 'studio' ? 1 : 0.4,
  };
};
const systemStep = (kind) => ({ label: `${KINDS[kind].label} settings`, entry: 'Settings', bytes: (ctx) => build.read(dev(ctx), T.SYSTEM, KINDS[kind].id), accept: (raw) => isWrite(raw) && read(raw).type === T.SYSTEM && read(raw).id === KINDS[kind].id, expect: 1, timeout: 5000, seconds: 0.5 });

function simulator() {
  const st = { id: 0, mem: new Map(), rom: new Map(), playing: 1, bank: 0 };
  const key = (type, id) => `${type}:${id}`, put = (type, id, name, data) => st.mem.set(key(type, id), { type, id, name, data: Uint8Array.from(data) });
  for (const kind of ['studio', 'chain', 'preset']) for (const [i, n] of Object.entries(NAMES[kind])) st.rom.set(key(KINDS[kind].type, i), n);
  const preset = (id, name, alg, set = {}) => { const d = M.newPreset(alg); for (const r of M.recordsOf(alg)) if (set[r[1]] !== undefined) d[M.VALUE + r[0]] = set[r[1]] & 255; M.setName(d, name); put(T.PRESET, id, name, M.toBytes(d)); return d; };
  const p = [[200, 'Demo Hall', 13], [201, 'Demo Chorus', 200], [202, 'Demo Echo', 151], [203, 'Demo Rotor', 295]].map(([id, n, alg]) => { const d = preset(id, n, alg); M.learn('preset', id, d); return id; });
  const c = M.newChain(); M.insertBox(c, 1); M.insertBox(c, 2); p.slice(0, 3).reverse().forEach((id, i) => { put16(c, M.boxAt(i), id); M.quickFrom(c, M.chainQuick(i), id); }); M.setName(c, 'Demo Chain'); put(T.CHAIN, 200, 'Demo Chain', M.toBytes(c)); M.learn('chain', 200, c);
  const s = M.newStudio(); P.playOn(s, 0, 200); s[M.busAt(2) + 8] = 0; P.playOn(s, 2, 200); P.playOn(s, 4, 203); M.setName(s, 'Demo Studio');
  s.set([0x69, 1, 1, 7, 0, 1, 96], M.MODS.studio.mods); s.set([0, 20, 60, 0, 1], M.MODS.studio.lfo + 2); put(T.STUDIO, 200, 'Demo Studio', M.toBytes(s));
  M.forget();
  put(T.SYSTEM, M.MASTER_ID, 'Master', M.toBytes(M.newMaster())); put(T.SYSTEM, M.REMOTE_ID, 'RSP8 Config', M.toBytes(M.newRemote()));
  // the factory's own are not known here: an object of ours of the same kind stands for each
  const romData = (type, id) => { const kind = M.kindOf(type, id); if (kind === 'preset') return M.toBytes(M.newPreset(M.algorithmOf(id) ?? 1)); const d = KINDS[kind].init(); if (kind === 'chain') { d[HEAD + 2] = M.chainWidth(id) || 2; } return M.toBytes(d); };
  const objectAt = (type, id) => { const o = st.mem.get(key(type, id)), rom = st.rom.get(key(type, id)); return o ?? (rom !== undefined ? { type, id, name: rom, data: romData(type, id), rom: true } : null); };
  const info = (type, id) => { const o = objectAt(type, id), b = Array.from(build.new(st.id, type, id, o?.data.length ?? 0, o && !o.rom ? 1 : 0, o?.name ?? '?')); b[4] = MSG.INFO; return b; };
  const ack = (type, id, offs, size, code) => { const b = Array.from(build.dump(st.id, type, id, offs, size)); b[4] = code ? MSG.DNAK : MSG.DACK; b.splice(-2, 2, ...(code ? [code] : []), 0xf7); return b; };
  const end = (type, bank) => { const b = Array.from(build.delBank(st.id, type, bank)); b[4] = MSG.ENDOFBANK; return b; };
  const inBank = (type, bank, ram) => { const ids = new Set([...st.mem.values()].filter((o) => o.type === type).map((o) => o.id)); if (!ram) for (const k of st.rom.keys()) { const [t, i] = k.split(':').map(Number); if (t === type) ids.add(i); } return [...ids].filter((i) => Math.floor(i / 100) === bank).sort((a, b) => a - b); };
  const reply = (type, id) => { const o = objectAt(type, id); return o ? Array.from(build.write(st.id, type, id, 0, o.name, o.data)) : null; };
  const locked = (type, id) => type === T.STUDIO && id === st.playing;
  return {
    state: st,
    handle(raw) {
      const master = st.mem.get(key(T.SYSTEM, M.MASTER_ID)).data;
      if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, st.id, 6, 2, 7, 0x32, 0, 1, 0, 0, 0, 1, 9, 0, 0xf7]];
      if ((raw[0] & 15) === master[0x30] - 1) { if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 32) st.bank = raw[2]; if ((raw[0] & 0xf0) === 0xc0) { const id = st.bank * 100 + raw[1]; if (objectAt(T.STUDIO, id)) st.playing = id; } return null; }
      const m = read(raw);
      if (!m) return null;
      if (raw[2] !== st.id && raw[2] !== 127) return [];
      switch (m.msg) {
        case MSG.DIR: return [info(m.type, m.id)];
        case MSG.READ: return [reply(m.type, m.id) ?? ack(m.type, m.id, 0, 0, 4)];
        case MSG.DUMP: { const o = objectAt(m.type, m.id); return [o ? Array.from(build.load(st.id, m.type, m.id, m.offs, o.data.subarray(m.offs, m.offs + m.size))) : ack(m.type, m.id, m.offs, m.size, 4)]; }
        case MSG.DIRBANK: return [...inBank(m.type, m.bank, m.ramOnly).map((i) => info(m.type, i)), end(m.type, m.bank)];
        case MSG.READBANK: return [...inBank(m.type, m.bank, m.ramOnly).map((i) => reply(m.type, i)).filter(Boolean), end(m.type, m.bank)];
        case MSG.WRITE: if (!m.checksumOk) return [ack(m.type, m.id, 0, m.size, 2)]; if (locked(m.type, m.id)) return [ack(m.type, m.id, 0, m.size, 1)]; put(m.type, m.id, m.objName, m.data); return [ack(m.type, m.id, 0, m.size)];
        case MSG.LOAD: { const o = st.mem.get(key(m.type, m.id)); if (locked(m.type, m.id)) return [ack(m.type, m.id, m.offs, m.size, 1)]; if (!o || m.offs + m.size > o.data.length) return [ack(m.type, m.id, m.offs, m.size, 4)]; o.data.set(m.data, m.offs); return [ack(m.type, m.id, m.offs, m.size)]; }
        case MSG.CHANGE: { const o = st.mem.get(key(m.type, m.id)); if (o && m.objName && !locked(m.type, m.id)) o.name = m.objName; return [info(m.type, m.id)]; }
        case MSG.DEL: if (!locked(m.type, m.id)) st.mem.delete(key(m.type, m.id)); return [info(m.type, m.id)];
        default: return [];
      }
    },
  };
}
const WHAT = {
  [MSG.LOAD]: (m, w) => `${w}: ${m.size} bytes from ${m.offs}`, [MSG.DACK]: (_m, w) => `${w} taken`, [MSG.DNAK]: (m, w) => `${w} refused (${REFUSED[m.code] ?? m.code})`, [MSG.INFO]: (m, w) => (m.size ? `${w} "${m.objName}", ${m.size} bytes${m.inRam ? ', in RAM' : ''}` : `no ${w}`),
  [MSG.DIR]: (_m, w) => `question about ${w}`, [MSG.READ]: (_m, w) => `request for ${w}`, [MSG.DUMP]: (_m, w) => `request for ${w}`, [MSG.READBANK]: (m, w) => `request for ${w} of bank ${m.bank}`, [MSG.DIRBANK]: (m, w) => `request for the list of ${w} in bank ${m.bank}`,
  [MSG.ENDOFBANK]: (m) => `end of bank ${m.bank}`, [MSG.CHANGE]: (m, w) => `new name for ${w}: "${m.objName}"`, [MSG.DEL]: (_m, w) => `deletes ${w}`, [MSG.WRITE]: (m, w) => `${w} "${m.objName}"${m.checksumOk ? '' : ', damaged'}`,
};
function describe(raw) {
  const m = read(raw);
  if (!m) return null;
  const w = m.type === undefined ? '' : m.id !== undefined ? (M.kindOf(m.type, m.id) && KINDS[M.kindOf(m.type, m.id)].id ? `${typeText(m.type, m.id)} settings` : `${typeText(m.type, m.id)} ${m.id}`) : `${typeText(m.type, 0)}s`;
  return `KSP8 ${WHAT[m.msg]?.(m, w) ?? m.name}`;
}

// ------------------------------------------------------------------ definition
const modSections = [{ key: 'mods', label: 'FXMods' }, { key: 'ctl', label: 'LFO, ASR, FUN' }];
const each = (n, f) => Object.fromEntries(range(0, n).map(f));
const algorithmNote = (d) => { const a = M.algorithmAt(d), n = M.unitsFor(a); return n ? `${P.widthText(FX[a].w)}, ${count(n)}.` : ''; };
export default {
  coverage: 'Edits studios (inputs with pads and EQs, sends, eight effects buses in mono, stereo or 5.1, mix, outputs, quick pages, 40 FXMods, LFOs, ASRs, FUNs), chains of up to eight effects and FX presets of all 249 algorithms with every value text of OS 1.90, the Master settings and the RSP8 remote control; reads and writes all IDs 1-999 by name, dumps the user banks. Presets, chains and settings change live; a studio is heard after Store and play.',
  sysex: { manufacturer: [0x07], deviceIdDefault: 0 },
  identity: { family: [0x32, 0x00] },
  describeIdentity: (raw) => (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 7 && raw[6] === 0x32 ? `KSP8 (OS ${raw[12]}.${raw[13]}${raw[14]})` : null),
  keyboard: false,
  unitSetup: [
    { name: 'SysEx ID', value: 'the device ID set here', where: 'STUDIO button, MASTER soft key', need: 'everything this editor reads and sends.', required: true, more: 'It is 0 on a new unit. Device ID 127 reaches a KSP8 with any SysEx ID.' },
    { name: 'StudioChanl', value: '1 to 16, not None', where: 'STUDIO button, MASTER soft key', need: 'playing a studio from here, and storing one.', more: 'It is 9 on a new unit. The editor reads which it is.' },
    { name: 'Edit pages', value: 'saved or left', when: 'while editing here', need: 'choosing and storing studios: the unit waits while it asks whether to save.' },
  ],
  minGap: 20,
  gapAfter,
  speedTest: { read: { probe: { label: 'Object request', bytes: (ctx) => build.dir(dev(ctx), T.STUDIO, 1), match: (raw) => read(raw)?.msg === MSG.INFO } } },
  isOwn: M.isKsp8,
  isRequest: (raw) => M.isKsp8(raw) && [MSG.DUMP, MSG.DIR, MSG.READ, MSG.READBANK, MSG.DIRBANK].includes(raw[4]),
  recognise: (raw) => !!decode(raw),
  describe,
  simulate: simulator,
  libraryItems: (msgs) => msgs.map((m, i) => { const x = decode(m), r = x ? null : read(m); return x ? { key: String(i), label: KINDS[x.kind].id ? `${KINDS[x.kind].label} settings` : `${KINDS[x.kind].label} ${x.id}`, name: KINDS[x.kind].id ? '' : x.name, object: x.kind, data: x.data, msgs: [m] } : { key: String(i), label: r?.type !== undefined ? `${typeText(r.type, r.id)} ${r.id ?? ''}`.trim() : `Message ${i + 1}`, name: r?.objName ?? '', msgs: [m] }; }),
  sendQuestion: (msgs) => {
    const all = [...new Set(msgs.map(decode).filter(Boolean).map((x) => (KINDS[x.kind].id ? `the ${KINDS[x.kind].label} settings` : `${KINDS[x.kind].label} ${x.id}`)))];
    return all.length ? { title: 'Overwrite the unit\'s memory', text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the KSP8.`, ok: 'Replace' } : null;
  },
  skipOnSend: (b) => (M.isKsp8(b) && !decode(b) ? (isWrite(b) ? 'an object this editor does not know' : 'a reply of the unit, no object') : null),
  rewriteOnSend: (b, ctx) => (isWrite(b) && b[2] !== dev(ctx) ? [Uint8Array.from([...b.slice(0, 2), dev(ctx), ...b.slice(3)])] : null),
  /** A studio of the bank may be the one that plays: another is chosen before them. The Master settings are found again after them. */
  tidySend: (msgs, ctx) => {
    const ids = msgs.map(decode).filter((x) => x?.kind === 'studio').map((x) => x.id), rest = range(1, 99).reverse().find((id) => NAMES.studio[id] !== undefined && !ids.includes(id));
    return [...(ids.length && rest ? choose(rest) : []), ...msgs, ...(msgs.some(isWrite) ? [build.load(dev(ctx), T.SYSTEM, M.MASTER_ID, UNUSED, [0])] : [])];
  },
  awaitOnSend: (b) => { if (!isWrite(b)) return null; const m = read(b); return { answer: (raw) => { const r = read(raw); return !!r && (r.msg === MSG.DACK || r.msg === MSG.DNAK) && r.type === m.type; }, ok: (raw) => raw[4] === MSG.DACK, timeout: waitFor(b.length) }; },
  fullDump: [...['preset', 'chain', 'studio'].flatMap((k) => range(0, 10).map((b) => bankStep(k, b))), systemStep('master'), systemStep('remote')],
  requests: [{ label: 'Studios of bank 2 (200-299)', bytes: (ctx) => build.dirBank(dev(ctx), T.STUDIO, 2, false) }],
  objects: [
    {
      ...common('studio'), notLive: true, page: 'Studio', icon: '◫', params: P.studioParams(), namesFrom: ['preset', 'chain'],
      sections: [{ key: 'path', label: 'Signal path' }, { key: 'inputs', label: 'Inputs' }, { key: 'sends', label: 'Sends' }, { key: 'buses', label: 'FX buses' }, { key: 'quick', label: 'Quick pages' }, { key: 'mix', label: 'Mix' }, { key: 'outputs', label: 'Outputs' }, ...modSections],
      groupInfo: {
        'Signal path': { draw: drawPath, note: unitsNote }, 'FX bus': { note: 'Up to eight settings of each effect have a value of their own in the studio. It counts instead of the preset\'s.' }, ...P.noGraphs,
        ...each(8, (b) => [`FX bus ${b + 1}`, { note: busNote(b) }]), ...each(8, (i) => [`Input ${i + 1}`, { note: inputNote(i) }]),
      },
      note: 'Inputs, effects and outputs together. The unit locks the studio it plays: changes are heard after Store and play.',
      sendAll: {
        label: 'Store and play', title: 'Stores the studio under its ID and plays it', question: (d, ctx) => { const id = playId(d), n = P.nameFor('studio', id, ctx); return `Store as Studio ${id} and play it?${n ? ` This replaces "${n}".` : ''} The sound stops for a moment.`; },
        build: (d, ctx) => { const id = playId(d), out = storeStudio(id, d, ctx); setLive('studio', id, d); return out; },
      },
      actions: [refill('studio'), initAction('studio')],
    },
    {
      ...common('chain'), page: 'Chain', icon: '⛓', params: P.chainParams(), namesFrom: ['preset'],
      sections: [{ key: 'boxes', label: 'Boxes' }, { key: 'quick', label: 'Quick pages' }, ...modSections],
      groupInfo: {
        Chain: {
          note: (d) => { const n = M.unitsIn(d); return `${M.boxesOf(d)} of 8 boxes${n === null ? '' : `, ${n} of ${M.DSP} DSP units`}.`; },
          draw: ({ data: d, ctx }) => blockChain(range(0, M.boxesOf(d)).map((i) => ({ label: FX[M.algorithmOf(u16(d, M.boxAt(i)))]?.n ?? `Box ${i + 1}`, sub: nameOfId('preset', u16(d, M.boxAt(i)), ctx) })), { perRow: 2, w: 86 }),
        },
        'Box 1 quick page': { note: 'Up to eight settings of each effect have a value of their own in the chain. It counts instead of the preset\'s.' }, ...P.noGraphs, ...each(8, (i) => [`Box ${i + 1}`, { note: (d) => { const a = M.algorithmOf(u16(d, M.boxAt(i))), n = M.unitsFor(a); return n ? `${FX[a].n}, ${count(n)}.` : ''; } }]),
      },
      note: 'Up to eight FX presets one after the other, for one effects bus of a studio.', warning: () => (state.live.chain?.ram ? null : LOCAL),
      actions: [...chainActions, refill('chain'), initAction('chain')],
    },
    {
      ...common('preset'), page: 'FX Preset', icon: '✶', params: P.presetParams(), sections: [{ key: 'main', label: 'FX Preset' }], groupInfo: { Effect: { note: algorithmNote }, Parameters: { envelope: false } },
      note: 'One effect with its settings, for a bus of a studio or a box of a chain.', warning: () => (state.live.preset?.ram ? null : LOCAL), actions: [initAction('preset')],
    },
    {
      ...common('master'), page: 'Master', icon: '⚙', params: P.masterParams(), sections: [{ key: 'main', label: 'Master' }, { key: 'inputs', label: 'Inputs' }, { key: 'outputs', label: 'Outputs' }], autoLoad: true,
      groupInfo: { 'Inputs and outputs': { note: (d) => (d[HEAD + 0x0c] ? 'The inputs and outputs of the studio count, not those of these pages.' : 'The inputs and outputs of these pages count, not those of the studio.') } },
      note: 'Changed in the unit at once. A changed SysEx ID also has to be set here.',
    },
    {
      ...common('remote'), page: 'Remote control', icon: '✥', params: P.remoteParams(), sections: [{ key: 'main', label: 'RSP8' }, { key: 'knobs', label: 'Knobs' }, { key: 'joysticks', label: 'Joystick' }], autoLoad: true, cols: 2,
      note: 'What the RSP8\'s knobs and joystick send in MIDI mode: eight banks of each. Cur is the channel of the bus shown, Stu the studio\'s.',
    },
  ],
  midiNotes: [
    'SysEx F0 07 <device ID> 32 <message> ... F7: the K2000\'s object messages with product byte 32. The unit answers its own SysEx ID and 127.',
    'Object types: 141 FX presets, 146 chains, 145 studios, 100 with ID 38 (Master) and 39 (RSP8). READ (0A), WRITE (09), LOAD (01, part of an object), DIR (04), DIRBANK (0C) and READBANK (0B) work with them.',
    'Never send DUMP, LOAD or WRITE with types 0 to 3: they reach the unit\'s memory and flash. Message 1B writes to the DSPs.',
    'The studio that plays refuses LOAD and WRITE. After a program change the unit needs up to half a second before it takes a studio.',
    'A program change on the studio channel chooses a studio, on a bus\'s channel its preset or chain: ID = bank x 100 + program, the bank by controller 32.',
    'After a WRITE that made a table of the unit grow, OS 1.90 can go on with an old copy of the Master settings until one byte of them is loaded: this editor does so after storing.',
  ],
};
export const _test = { KINDS, state, setLive, decode, store, storeStudio, choose, holds, simulator, describe, pathOf, LISTS };
