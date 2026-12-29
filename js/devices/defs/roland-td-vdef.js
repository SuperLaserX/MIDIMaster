// The editor of a Roland V-Drums module without an edit buffer (TD-17, TD-07, TD-02) from the kits, triggers and setup of roland-td-vkit.js: addresses, pages, whole sends, dump, simulator.
//
// Every message writes into the memory itself, and the unit keeps what is changed. So the Kit page works on one kit of the memory, the one read last (stateOf), whatever the unit plays since.
// Before a kit was read nothing is sent. Every send of a whole kit asks first and names the kit. The TD-50 (roland-td50.js) works the same way.
//
//   const { def, test } = vdef({ P, model: [SysEx model ID], identity: [reply], kits, trigger, setup: base address, kitStep, words, unitSetup, coverage, ... })
import { addrToInt, dt1, intToAddr, parseDt1, rq1 } from '../../core/midi/roland.js';
import { zencore } from './zencore-layout.js';
import { zencoreAreas, at } from './zencore-areas.js';
import { ascii, num, OTHERS } from './roland-td-vkit.js';
import { vkitTranslate } from './roland-td-vtranslate.js';

const sections = (list) => list.map(([key, label]) => ({ key, label })), groups = (list) => list.map((group) => ({ group }));
const NO_CURVE = { envelope: false }, CUR = 0;

export function vdef(C) {
  const { P, kits: KITS, midi } = C, { KIT, TRIGGER, SETUP, CURRENT, N } = P, w = KITS > 99 ? 3 : 2, no = (i) => num(i + 1, w);
  const NOT_TRIED = 'Never tried on a unit: make a complete dump first.', KEPT = 'keeps every change at once: it has no edit buffer.', UNTRIED = `Writing over MIDI has not been tried on a ${N}.`;
  const Z = zencore({ model: C.model });
  const A = zencoreAreas(Z, {
    name: N, definition: () => def,
    areas: [
      ...(KIT ? [{ key: 'current', label: 'Kit being played', base: CUR, L: CURRENT, object: null, dump: false, seconds: 1 }] : []), // without kits it is a setting of the setup page
      { key: 'setup', label: 'Setup', base: KIT ? at(1) : CUR, L: SETUP, object: 'setup', seconds: 1 },
      { key: 'trigger', label: 'Triggers', base: at(2), L: TRIGGER, object: 'trigger', seconds: 1 },
      ...(KIT ? [{ key: 'kits', label: (i) => `Kit ${no(i)}`, base: at(3), step: at(0, 2), count: KITS, L: KIT, object: 'kit', entry: 'Kits', seconds: C.seconds, init: (i) => { const d = P.setKitName(KIT.init(), `Kit ${i + 1}`); return P.M.kit.subName ? P.setSubName(d, 'Demo') : d; } }] : []),
    ],
  });
  /** What is known of one connection: kit = the kit of the memory that the page shows (null: none read); playing: the kit the unit was last known to play. */
  const states = new WeakMap(), fresh = () => ({ kit: null, trigger: null, setup: null, playing: null });
  function stateOf(x) { const k = x?.loadedKeys ?? x?.loaded ?? x; if (!k || typeof k !== 'object') return fresh(); if (!states.has(k)) states.set(k, fresh()); return states.get(k); }

  /** Only the bytes that changed, into the place the page shows; `ask`: blocks the unit may change with it, read again. from: a step of undo, whose messages carry every value. */
  const sendParam = (area, L, place) => (p, _v, data, ctx, from) => {
    const i = place(ctx);
    if (i === null || (p.local && !p.others)) return null;
    const base = A.address(area, i), message = ([o, n]) => dt1(Z.model, ctx.deviceId, intToAddr(base + Z.locate(L, o).addr), Array.from(data.subarray(o, o + n)));
    if (p.others) return p.changed(data, from).map(message);
    const out = [message(p.where(data))];
    if (p.ask && !from) for (const o of p.ask(data)) { const { block } = Z.locate(L, o); out.push(rq1(Z.model, ctx.deviceId, intToAddr(base + block.addr), block.size)); }
    return out;
  };
  const page = (area, L, place, load) => ({
    size: L.size, params: L.params, init: L.init, needs: 'sysex', fetch: load, sendParam: sendParam(area, L, place),
    receive: (raw, data, ctx) => { const i = place(ctx); if (i === null) return null; const d = Uint8Array.from(data); return Z.place(L, A.address(area, i), raw, d) ? d : null; },
    toSyx: (data, ctx) => A.write(ctx?.deviceId ?? 0x10, L, A.address(area, place(ctx ?? {}) ?? 0), data),
    fromSyx: A.fromSyx(L, [area]),
  });
  const unread = (place) => (ctx) => (place(ctx) === null ? `Nothing read from the ${N} yet: changes stay in the editor.` : '');
  const select = (ctx, i) => { stateOf(ctx).playing = i; return A.setBytes(ctx.deviceId, CUR, [i]); };
  async function playingKit(api) {
    const [i] = await A.readBytes(api, CUR, 1);
    if (i >= KITS) throw new Error(`The ${N} answers with kit ${i + 1}.`);
    stateOf(api.g).playing = i;
    return i;
  }
  /** The number of the kit played, when the unit sends it. */
  const heard = (raw, ctx) => { const m = parseDt1(raw, Z.model); if (!m?.ok || addrToInt(m.addr) !== CUR || m.data.length !== 1 || m.data[0] >= KITS) return false; stateOf(ctx).playing = m.data[0]; return true; };

  // ---------------------------------------------------------------- kit
  const makeKit = () => {
    const place = (ctx) => stateOf(ctx).kit, nameIn = (ctx, i) => String(ctx?.names?.kit?.get?.(`0:${i}`) ?? '').trim(), holds = (n) => (n ? ` It holds "${n}".` : '');
    const readKit = async (api, i) => { const d = await A.read(api, KIT, A.address('kits', i)); stateOf(api.g).kit = i; return d; };
    const live = page('kits', KIT, place, async (api) => readKit(api, await playingKit(api))), K = P.M.kit;
    const nameMessage = (o, n) => (d, ctx) => { const i = place(ctx); return i === null ? null : [dt1(Z.model, ctx.deviceId, intToAddr(A.address('kits', i) + o), Array.from(d.subarray(o, o + n)))]; };
    const nameField = (label, o, length, get, set) => ({ label, length, get, set, chars: ascii, help: `${length} characters: letters, digits and signs`, send: nameMessage(o, length) });
    const { toCommon, fromCommon } = vkitTranslate(P, C.translate);
    return {
      ...live, key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', cols: 3, autoLoad: true, namesFrom: ['kit'],
      receive: (raw, data, ctx) => (heard(raw, ctx) ? Uint8Array.from(data) : live.receive(raw, data, ctx)), // (the page's note follows)
      sections: sections(C.sections), layout: groups([...C.cards, ...P.pads.map((p) => `MIDI ${p}`), ...P.heads, OTHERS]),
      groupInfo: {
        'Multi-effect': NO_CURVE,
        'Multi-effect steps': { note: 'Each step sets its volume, 0 to 127. The 16 steps repeat at the effect\'s rate.', steps: { lanes: { '': 'Level' }, zero: { '': 0 } } },
        Equalizer: { envelope: false, eq: { bands: [{ type: 'lowshelf', label: 'Low', freq: 'pad.eq.lf', gain: 'pad.eq.lg' }, { type: 'peak', label: 'Mid', freq: 'pad.eq.mf', gain: 'pad.eq.mg', q: 'pad.eq.mq' }, { type: 'highshelf', label: 'High', freq: 'pad.eq.hf', gain: 'pad.eq.hg' }] } },
        ...C.groupInfo,
      },
      kit: {
        label: 'Pads', section: 'pads', keepOrder: true, places: true, maps: () => [{ key: 'pads', label: 'Pads', kit: { label: '', notes: P.heads.map((label, note) => ({ note, label })) } }],
        columns: C.columns.map(([key, label, help]) => ({ key, label, ...(help ? { help } : {}) })), param: (_k, col, s) => KIT.byKey.get(`p${s}.${col}`) ?? null, channel: () => null, note: C.kitNote,
      },
      warning: unread(place),
      name: P.kitName, setName: P.setKitName,
      nameField: [nameField('Name', 0, K.name, P.kitName, P.setKitName), ...(K.subName ? [nameField('Sub name', K.name, K.subName, P.subName, P.setSubName)] : [])],
      category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon, generator: false,
      badge: (g) => { const i = stateOf(g).kit; return i === null ? null : { text: `Kit ${no(i)}`, title: 'The kit of the memory that this page shows and changes' }; },
      note: (ctx) => {
        const { kit: i, playing } = stateOf(ctx), other = i !== null && playing !== null && playing !== i ? ` The ${N} plays kit ${no(playing)} now: Get from device reads that one.` : '';
        return i === null ? `${NOT_TRIED} The ${N} ${KEPT}` : `Your changes go into kit ${no(i)}. The ${N} ${KEPT} ${NOT_TRIED}${other}`;
      },
      sendAll: {
        label: `Send to ${N}`, title: 'Write the whole kit into the memory, in place of the kit this page was read from',
        question: (d, ctx) => { const i = place(ctx); return `Write "${P.kitName(d)}" into kit ${no(i ?? 0)} of the ${N}?${holds(nameIn(ctx, i ?? 0))}${i === null ? ' No kit was read yet, so it is the first one.' : ''} ${UNTRIED}`; },
        build: (d, ctx) => A.write(ctx.deviceId, KIT, A.address('kits', place(ctx) ?? 0), d),
      },
      slots: {
        label: 'Kits', banks: [[0, 'Kits']], count: () => KITS, slotLabel: (_b, i) => no(i), needs: 'sysex', name: P.kitName,
        recall: (_b, i, ctx) => select(ctx, i),
        fetchName: async (api, _b, i) => P.kitName(await A.readBytes(api, A.address('kits', i), K.name)),
        fetch: async (api, _b, i) => { await api.g.client.send(Uint8Array.from(select(api.ctx, i))); return readKit(api, i); },
        store: (_b, i, ctx, d) => A.write(ctx.deviceId, KIT, A.address('kits', i), d),
        storeQuestion: (_b, i, ctx, d) => `Store "${P.kitName(d)}" as kit ${no(i)}?${holds(nameIn(ctx, i))} ${UNTRIED}`,
        note: () => 'Play selects the kit. Edit selects and reads it: your changes then go into that kit.',
      },
    };
  };

  // ---------------------------------------------------------------- triggers and setup: one of each in the memory
  const single = (area, L, more) => {
    const place = (ctx) => (stateOf(ctx)[area] ? 0 : null);
    return {
      ...page(area, L, place, async (api) => { const d = await A.read(api, L, A.address(area)); stateOf(api.g)[area] = true; return d; }), key: area, mainlib: false, generator: false, cols: 3, warning: unread(place),
      sendAll: { label: `Send to ${N}`, title: `Write all of it into the ${N}`, question: () => `Write the ${more.label.toLowerCase()} into the ${N}, over its own? ${UNTRIED}`, build: (d, ctx) => A.write(ctx.deviceId, L, A.address(area), d) }, note: `${NOT_TRIED} The ${N} ${KEPT}${more.also ? ` ${more.also}` : ''}`, ...more,
    };
  };
  const trigger = single('trigger', TRIGGER, {
    page: 'Triggers', icon: '◎', label: 'Trigger settings', sections: sections([['inputs', 'Inputs'], ['all', 'All inputs']]), layout: groups(['Input', 'Basic', 'Advanced', ...C.triggerCards, 'Crosstalk cancel', OTHERS]), groupInfo: { Basic: NO_CURVE, Advanced: NO_CURVE },
  });
  const setup = single('setup', SETUP, { page: 'Setup', icon: '⚙', label: 'Setup', layout: groups(C.setupCards), groupInfo: Object.fromEntries(C.setupCards.map((g) => [g, NO_CURVE])), also: C.setupNote });

  // ---------------------------------------------------------------- simulator
  /** The memory as the address map prints it, with first values of the editor's own; a new effect type or instrument takes such values too. */
  function simulate() {
    let whole = false;
    const S = A.simulator(C.identity, { extra: KIT ? [[CUR, [0]]] : [], after: (a, mem) => {
      const f = A.find(a);
      if (whole || f?.area.key !== 'kits') return;
      const b = KIT.blocks.find((x) => f.base + x.addr === a), layer = P.M.kit.layers[b?.key];
      if (!b || (b.key !== 'mfx' && !layer)) return;
      const d = KIT.init(), of = layer ? KIT.blocks.find((x) => x.key === layer.vedit && x.part === b.part) : b;
      d.set(mem.get(a), b.off);
      if (layer) P.startVEdit(d, b.key, b.part); else P.startFx(d, b.part);
      mem.get(f.base + of.addr).set(d.subarray(of.off, of.off + of.size));
    } });
    return { state: S.state, handle: (m) => {
      if (m.length === 2 && (m[0] & 0xf0) === 0xc0) { if (m[1] < KITS) { S.ensure(CUR); S.state.mem.get(CUR)[0] = m[1]; } return []; } // a program change selects a kit
      whole = m.length > 40; return S.handle(m);
    } };
  }

  const IDENTITY = C.identity;
  const def = {
    identity: { family: IDENTITY.slice(6, 8), model: IDENTITY.slice(8, 10) },
    unitSetup: [
      { name: midi.receive, value: 'ON', where: midi.where, need: 'everything this editor reads and sends.', required: true },
      { name: 'Device ID', value: '17', where: midi.where, need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
      { name: midi.transmit, value: 'ON', where: midi.where, need: 'following what you change on the unit.' },
      { name: midi.notes, value: 'ON', where: midi.notesWhere ?? midi.where, need: 'playing its sounds and following its pads.' },
    ],
    coverage: C.coverage, sysex: { manufacturer: [0x41], model: Z.model, deviceIdDefault: 0x10 }, minGap: 20,
    speedTest: { only: true, read: { dump: KIT ? 'kit' : 'trigger' } }, // requests only
    ...A.messages, simulate, objects: [...(KIT ? [makeKit()] : []), trigger, setup], midiNotes: C.midiNotes,
  };
  return { def, test: { Z, A, P, stateOf, IDENTITY, CUR } };
}
