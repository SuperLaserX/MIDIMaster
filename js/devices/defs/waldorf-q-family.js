// The editors of the Waldorf Micro Q, Q and Q+: one design in three units. waldorf-microq.js and waldorf-q.js give what differs.
//
// The unit plays one sound (Sound mode) or a multi of sixteen instruments (Multi mode), each with a sound and an edit buffer.
// Any multi message, a request too, puts it into Multi mode: reads of multis put the mode back. The mode message puts it there as
// well, but then loads the stored multi over the edited one, also when it already is in Multi mode: it is used for Sound mode only.

import { byteName, changedAt, charRange } from '../generic/namefield.js';

const CHARS = charRange(32, 126);
const field = (at, length, more) => ({ ...byteName({ at, length }), chars: CHARS, help: `${length} characters: letters, digits and signs`, ...more });
const nameKeys = (n, key = 'name') => Array.from({ length: n }, (_, i) => `${key}${i + 1}`);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const at = (d, [b, n]) => d[0] === b && d[1] === n;


/** o: X (codec), P (parameters), name, coverage, translate, simulate, identity, tidy and multiNote (texts), effectAlone, itsOwn, playing,
 *  storeGap; changeGap: the pause after each change (0); keepsMode: a message for Sound mode is not sent to a unit that is in it (see
 *  soundMsgs); alwaysPick: see pick; wholeMulti: an instrument gets another sound with the whole multi; sharing (text), status: the
 *  multi's column that says what plays an instrument; deviceIds, namesFrom: as in a definition; extra(kit): more objects, kinds of dump
 *  and dump steps. */
export function qFamily(o) {
  const { X, P } = o;
  const { ID, AT } = X;
  const SOUND_NAME = field(X.AT.name, 16);
  const CATEGORY = field(X.AT.category, 4, { label: 'Category', help: 'Any 4 characters; the unit can look for sounds by it' });
  const MULTI_NAME = field(16, 16);
  const DRUM_NAME = field(368, 16);
  const soundName = (d) => SOUND_NAME.get(d).trim();
  const multiName = (d) => MULTI_NAME.get(d).trim();
  const drumName = (d) => DRUM_NAME.get(d).trim();
  const dev = (ctx) => ctx?.deviceId ?? 0x7f;
  // part: what the Sound page edits: -1 the sound of Sound mode, 0-15 an instrument; chosen: by the user, so the unit follows;
  // drums: the instrument that plays a drum map; link: the instrument (1-4) the global effect 2 comes from, as far as known
  // multi: the unit is in Multi mode, as far as known from its answers and from what was sent; null: not known
  const unit = { part: -1, chosen: false, drums: -1, link: 0, multi: null };
  const then = (make, multi) => (...a) => { unit.multi = multi(...a); return make(...a); };
  const M = { ...X.M, mode: then(X.M.mode, (_dev, v) => !!(v & 1)), global: then(X.M.global, () => null), ...Object.fromEntries(['multi', 'multiReq', 'multiParam'].map((k) => [k, then(X.M[k], () => true)])) };
  /** Byte p of a sound can be changed alone. In Multi mode the unit takes the effects only of the instruments they are heard of (from
   *  o.effectAlone); those of the others go with the whole sound. */
  const alone = (i, p) => i < 0 || p < 128 || p > 159 || o.effectAlone(i, p, unit.link);
  const forget = (ctx, ...keys) => keys.forEach((k) => ctx?.loaded?.delete?.(k));

  async function ask(api, bytes, ok, timeout = 3000) {
    const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => ok(X.parse(raw)), timeout });
    return X.parse(Uint8Array.from(r.raw ?? r)).data;
  }
  const readMode = async (api) => {
    const v = X.modeOf(await ask(api, M.modeReq(dev(api.ctx)), (m) => m?.id === ID.mode));
    unit.multi = !!(v & 1);
    return v;
  };
  async function readSound(api, place) {
    try { return X.cleanSound((await ask(api, M.soundReq(dev(api.ctx), place), (m) => m?.id === ID.sound && at(m.data, place), place[0] === 3 ? 1500 : 3000)).slice(2)); } catch (e) {
      if (place[0] === 3) throw new Error('No answer: is there a memory card in the unit?');
      throw e;
    }
  }
  const toMulti = (ctx) => M.multiReq(dev(ctx), [0, 0]);
  /** A multi; the unit is in Multi mode afterwards, unless back: true puts back the mode it was in. */
  async function readMulti(api, place, { back = true } = {}) {
    const mode = await readMode(api);
    const read = async () => X.cleanMulti((await ask(api, M.multiReq(dev(api.ctx), place), (m) => m?.id === ID.multi && at(m.data, place))).slice(2));
    try {
      // coming from Sound mode, the first answer still has other sounds in instruments 2-4
      if (!(mode & 1) && place === X.EDIT) await read();
      return await read();
    } finally { if (back && !(mode & 1)) api.send(M.mode(dev(api.ctx), mode)); }
  }
  const rawDrum = async (api, place) => (await ask(api, M.drumReq(dev(api.ctx), place), (m) => m?.id === ID.drum && at(m.data, place))).slice(2);
  /** The drum map playing now, or null: the unit's edit buffer keeps the last one when no instrument plays one any more. */
  async function playingDrum(api) {
    if (!((await readMode(api)) & 1)) return null;
    const m = await readMulti(api, X.EDIT, { back: false });
    unit.drums = Array.from({ length: X.INSTRUMENTS }, (_, i) => m[X.instAt(i)]).findIndex((b) => b > 3);
    if (unit.drums >= 0) unit.link = (await readGlobal(api))[AT.link] ?? 0;
    return unit.drums < 0 ? null : X.cleanDrum(await rawDrum(api, X.EDIT));
  }
  const readGlobal = (api) => ask(api, M.globalReq(dev(api.ctx)), (m) => m?.id === ID.global);

  /** The unit in the mode the Sound page edits: it follows a choice made here, else the page follows the unit. */
  async function agree(api) {
    const v = await readMode(api);
    if (!unit.chosen) { unit.part = v & 1 ? v >> 1 : -1; return; }
    if (!!(v & 1) !== unit.part >= 0) api.send(unit.part < 0 ? M.mode(dev(api.ctx), v & 0x1e) : toMulti(api.ctx));
  }
  const place = () => (unit.part < 0 ? X.EDIT : X.partBuffer(unit.part));
  const inst = () => Math.max(0, unit.part);
  /** Into Sound mode. o.keepsMode: a unit that is in Sound mode already would take another place's sound at this message, and the changes
   *  meant for the one opened; so none is sent then, and a unit in an unknown mode goes through Multi mode. */
  const toSound = (ctx) => (!o.keepsMode || unit.multi ? [M.mode(dev(ctx), 0)] : unit.multi === null ? [toMulti(ctx), M.mode(dev(ctx), 0)] : []);
  const soundMsgs = (d, ctx) => [...(unit.part < 0 ? toSound(ctx) : [toMulti(ctx)]), M.sound(dev(ctx), place(), d)];

  /** Opens a stored sound with bank select and program change where the unit takes them; true when it could. o.alwaysPick: the unit is
   *  made to take them for the moment. */
  async function pick(api, b, n) {
    const g = await readGlobal(api);
    const rx = g[AT.rxProgram];
    if ((rx !== 2 && !o.alwaysPick) || b > 2) return false;
    const ch = g[AT.channel] ? g[AT.channel] - 1 : api.ctx.channel ?? 0;
    const taking = (v) => (rx === 2 ? [] : [M.globalParam(dev(api.ctx), AT.rxProgram, v)]);
    api.send([...taking(2), [0xb0 | ch, 32, b], [0xc0 | ch, n], ...taking(rx)]);
    return true;
  }
  /** Opens stored multi n, whose data is d; the unit is in Multi mode. o.alwaysPick: by a program change that names no bank, as sent to
   *  the edit buffer it would replace the multi chosen before, in the unit's memory. */
  async function pickMulti(api, b, n, d) {
    forget(api.ctx, 'sound', 'drum');
    if (o.alwaysPick && b === 0) {
      const g = await readGlobal(api);
      const rx = g[AT.rxProgram];
      const ch = g[AT.channel] ? g[AT.channel] - 1 : api.ctx.channel ?? 0;
      const taking = (v) => (rx === 1 ? [] : [M.globalParam(dev(api.ctx), AT.rxProgram, v)]);
      api.send([...taking(1), [0xc0 | ch, n], ...taking(rx)]);
      for (let i = 0; i < 3; i++) if (same(await readMulti(api, X.EDIT, { back: false }), d)) { drumsOf(d); return; } // it may still be loading
    }
    api.send(multiMsgs(d, api.ctx)); // a card's multi, or the unit did not follow
  }
  /** Another sound for instrument i. o.wholeMulti: with the whole multi. Else by a change, which the unit gives to the instrument chosen on its panel as well, so that one gets its own back. */
  async function loadInstrument(api, i, b, n) {
    const ctx = api.ctx;
    // a drum map's number goes before its bank, as those banks are shorter
    const msgs = (k, x, y) => { const m = [M.multiParam(dev(ctx), X.instAt(k), x), M.multiParam(dev(ctx), X.instAt(k) + 1, y)]; return x > 3 ? m.reverse() : m; };
    if (o.wholeMulti) {
      const d = await readMulti(api, X.EDIT);
      d[X.instAt(i)] = b; d[X.instAt(i) + 1] = n;
      api.send(M.multi(dev(ctx), X.EDIT, d));
      return;
    }
    const k = (await readMode(api)) >> 1;
    if (k === i) { api.send(msgs(i, b, n)); return; }
    const m = await readMulti(api, X.EDIT);
    const kept = await readSound(api, X.partBuffer(k));
    api.send([...msgs(i, b, n), ...msgs(k, m[X.instAt(k)], m[X.instAt(k) + 1]), M.sound(dev(ctx), X.partBuffer(k), kept)]);
  }

  // Now and then the unit tidies its flash memory: deaf for 14 s, and the store that started it is not kept.
  const TIDYING = 20000;
  /** Does `got` hold what was stored? The unit itself changes a few bytes (o.itsOwn). */
  const kept = (id, got, want) => got.length === want.length && got.every((v, i) => v === want[i] || (o.itsOwn[id] ?? []).includes(i));
  /** slots.stored (generic/storecheck.js) for places in the unit. A card place is not asked for: no card, no answer. */
  const readBack = (id, req, clean, inUnit) => async (api, b, i, d) => {
    if (b > inUnit) return true;
    for (let left = TIDYING; ; left -= 2500) { // a request sent while the unit is deaf is lost: asked again until it answers
      try { return kept(id, (await ask(api, req(dev(api.ctx), [b, i]), (m) => m?.id === id && at(m.data, [b, i]), 2500)).slice(2), clean(d)); } catch (e) { if (left <= 2500) throw e; }
    }
  };

  const oneOf = (id, clean) => (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.id === id) return clean(id === ID.global ? m.data : m.data.slice(2)); } return null; };

  // ------------------------------------------------------------------ sound
  const nameSend = (from, n, change) => (d, ctx, before) => changedAt(d, before, from, n).map((i) => change(ctx, from + i, d[from + i]));
  const soundChange = (ctx, p, v) => M.soundParam(dev(ctx), inst(), p, v);
  const soundObj = {
    key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.SOUND, init: X.initSound, params: P.SOUND_PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo: P.GROUP_INFO, cols: 2, autoLoad: true, namesFrom: [],
    target: {
      label: 'Edit', title: 'The sound of Sound mode, or of an instrument of the multi playing now',
      options: () => [[-1, 'Sound mode'], ...Array.from({ length: X.INSTRUMENTS }, (_, i) => [i, `Multi, instrument ${i + 1}`])],
      value: () => unit.part, set: (v) => { unit.part = Number(v); unit.chosen = true; },
    },
    note: `Select under Edit what the unit plays. Changes play at once; Store keeps them. ${o.tidy}`,
    name: soundName, setName: (d, n) => SOUND_NAME.set(d, n),
    nameField: [
      { ...SOUND_NAME, keys: nameKeys(16), send: nameSend(AT.name, 16, soundChange) },
      { ...CATEGORY, keys: nameKeys(4, 'cat'), send: nameSend(AT.category, 4, soundChange) },
    ],
    fetch: async (api) => { await agree(api); if (unit.part >= 0) unit.link = (await readGlobal(api))[AT.link] ?? 0; return readSound(api, place()); },
    // a change cannot carry an envelope's trigger: the OS takes it in a whole sound only
    sendParam: (p, _v, d, ctx) => (p.whole || !alone(unit.part, p.offset) ? M.sound(dev(ctx), place(), d) : p.picks ? [0, 1].map((i) => soundChange(ctx, p.offset + i, d[p.offset + i])) : soundChange(ctx, p.offset, X.ENV_MODES.includes(p.offset) && d[p.offset] & 0x20 ? d[p.offset] & 0x1f : d[p.offset])),
    sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound; nothing is stored', build: soundMsgs },
    toSyx: (d, ctx) => M.sound(dev(ctx), X.EDIT, d),
    fromSyx: oneOf(ID.sound, X.cleanSound),
    receive: (raw, d) => {
      const m = X.parse(raw);
      if (m?.id === ID.sound) return at(m.data, place()) ? X.cleanSound(m.data.slice(2)) : null;
      if (m?.id !== ID.soundParam || m.data[0] !== inst()) return null;
      const p = X.paramAt(m.data.slice(1));
      if (p >= X.SOUND) return null;
      const out = Uint8Array.from(d); out[p] = m.data[3]; return X.cleanSound(out);
    },
    actions: [{ label: 'Init', title: 'The unit\'s own starting sound', run: (api) => { const d = X.initSound(); api.setData(d); api.send(soundMsgs(d, api.ctx)); } }],
    slots: {
      label: 'Sounds', banks: [[0, 'Bank A'], [1, 'Bank B'], [2, 'Bank C'], [3, 'Card (X)']], count: 100, slotLabel: X.soundSlot, name: soundName, writable: () => true, autoNames: [0],
      recall: () => null,
      fetchName: async (api, b, i) => soundName(await readSound(api, [b, i])),
      play: async (api, b, i) => { await soundObj.slots.fetch(api, b, i); },
      fetch: async (api, b, i) => {
        const d = await readSound(api, [b, i]);
        await agree(api);
        let there = false;
        if (unit.part < 0) there = await pick(api, b, i); else { forget(api.ctx, 'multi'); await loadInstrument(api, unit.part, b, i); there = true; }
        // when the unit did not follow, its edit buffer gets the data
        if (!there || !same(await readSound(api, place()), d)) api.send(M.sound(dev(api.ctx), place(), d));
        return d;
      },
      store: (b, i, ctx, d) => M.sound(dev(ctx), [b, i], d),
      stored: readBack(ID.sound, M.soundReq, X.cleanSound, 2),
    },
    toCommon: o.translate.soundToCommon, fromCommon: o.translate.soundFromCommon,
    generator: { exclude: ['Not used', 'Not on the panel', 'Voices'] },
  };

  // ------------------------------------------------------------------ multi
  const drumsOf = (d) => { unit.drums = Array.from({ length: X.INSTRUMENTS }, (_, i) => d[X.instAt(i)]).findIndex((b) => b > 3); };
  const multiMsgs = (d, ctx) => { forget(ctx, 'sound', 'drum'); drumsOf(d); return [M.multi(dev(ctx), X.EDIT, d)]; };
  const multiObj = {
    key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: X.MULTI, init: X.initMulti, params: P.MULTI_PARAMS, cols: 3, autoLoad: true,
    sections: [{ key: 'parts', label: 'MIDI channels' }, { key: 'common', label: 'Common' }, ...Array.from({ length: X.INSTRUMENTS }, (_, i) => ({ key: `inst${i}`, label: `Inst ${i + 1}` }))],
    namesFrom: ['sound', 'drum', ...(o.namesFrom ?? [])],
    multi: {
      tab: 'parts', label: 'Instruments', count: X.INSTRUMENTS, section: (i) => `inst${i}`, partLabel: (i) => `Inst ${i + 1}`, on: (i, d) => o.playing(d[X.instAt(i) + 7]),
      columns: [
        { label: o.status, params: [o.status], role: 'on' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Sound', params: ['Sound'], role: 'patch' },
        { label: 'Volume', params: ['Volume'] }, { label: 'Panning', params: ['Panning'] }, { label: 'Output', params: ['Output'] },
      ],
      note: o.multiNote,
    },
    note: `A change here puts the unit into Multi mode. ${o.sharing}`,
    name: multiName, setName: (d, n) => MULTI_NAME.set(d, n),
    nameField: { ...MULTI_NAME, keys: nameKeys(16), send: nameSend(16, 16, (ctx, p, v) => M.multiParam(dev(ctx), p, v)) },
    fetch: (api) => readMulti(api, X.EDIT),
    sendParam: (p, _v, d, ctx) => {
      if (!p.picks) return M.multiParam(dev(ctx), p.offset, d[p.offset]);
      return multiMsgs(d, ctx); // a change would give the sound to the instrument chosen on the unit as well
    },
    sendAll: { label: 'Send to edit buffer', title: 'Switch to Multi mode and send the whole multi; nothing is stored', build: multiMsgs },
    toSyx: (d, ctx) => M.multi(dev(ctx), X.EDIT, d),
    fromSyx: oneOf(ID.multi, X.cleanMulti),
    receive: (raw, d) => {
      const m = X.parse(raw);
      if (m?.id === ID.multi) return at(m.data, X.EDIT) ? X.cleanMulti(m.data.slice(2)) : null;
      if (m?.id !== ID.multiParam || X.paramAt(m.data) >= X.MULTI) return null;
      const out = Uint8Array.from(d); out[X.paramAt(m.data)] = m.data[2]; return out;
    },
    actions: [{ label: 'Init', title: 'The unit\'s own starting multi', run: (api) => { const d = X.initMulti(); api.setData(d); api.send(multiMsgs(d, api.ctx)); } }],
    slots: {
      label: 'Multis', banks: [[0, 'Multis'], [1, 'Card (X)']], count: (b) => (b ? 10 : 100), slotLabel: X.multiSlot, name: multiName, writable: () => true, namesOnOpen: false, // reading them switches the mode
      recall: () => null,
      fetchName: async (api, b, i) => multiName(await readMulti(api, [b, i])),
      play: async (api, b, i) => { await multiObj.slots.fetch(api, b, i); },
      fetch: async (api, b, i) => { const d = await readMulti(api, [b, i], { back: false }); await pickMulti(api, b, i, d); return d; },
      store: (b, i, ctx, d) => M.multi(dev(ctx), [b, i], d),
      stored: readBack(ID.multi, M.multiReq, X.cleanMulti, 0),
    },
    toCommon: o.translate.multiToCommon, fromCommon: o.translate.multiFromCommon,
  };

  // ------------------------------------------------------------------ drum map
  const drumObj = {
    key: 'drum', page: 'Drum map', icon: '▦', label: 'Drum map', size: X.DRUM, init: X.initDrum, params: P.DRUM_PARAMS, sections: P.DRUM_TABS, layout: P.DRUM_LAYOUT, groupInfo: P.GROUP_INFO, cols: 4, namesFrom: ['sound'], fetchOnOpen: false,
    note: 'Heard while an instrument of the multi plays a drum map (Multi page, Sound D01-D20). The keys go up from drum to drum: give each a higher key than the one before.',
    name: drumName, setName: (d, n) => DRUM_NAME.set(d, n),
    nameField: { ...DRUM_NAME, keys: nameKeys(16), send: nameSend(368, 16, (ctx, p, v) => M.drumParam(dev(ctx), p, v)) },
    // not read when the page opens: often no instrument plays one
    fetch: async (api) => { const d = await playingDrum(api); if (!d) throw new Error('No instrument plays a drum map now. Open a stored one under Drum maps.'); return d; },
    sendParam: (p, _v, d, ctx) => {
      if (p.whole) return M.drum(dev(ctx), X.EDIT, d);
      // the effects and the arpeggiator of a playing map are in the sound of its instrument
      if (p.offset >= X.DRUM_FX && p.offset < 368) {
        const q = p.offset < X.DRUM_ARP ? p.offset - X.DRUM_FX + 128 : p.offset - X.DRUM_ARP + AT.arp;
        return unit.drums < 0 || !alone(unit.drums, q) ? M.drum(dev(ctx), X.EDIT, d) : M.soundParam(dev(ctx), unit.drums, q, d[p.offset]);
      }
      return (p.picks ? [0, 1] : [0]).map((i) => M.drumParam(dev(ctx), p.offset + i, d[p.offset + i]));
    },
    sendAll: { label: 'Send to edit buffer', title: 'Send the whole drum map to the instrument that plays one; nothing is stored', build: (d, ctx) => M.drum(dev(ctx), X.EDIT, d) },
    toSyx: (d, ctx) => M.drum(dev(ctx), X.EDIT, d),
    fromSyx: oneOf(ID.drum, X.cleanDrum),
    receive: (raw, d) => {
      const m = X.parse(raw);
      if (m?.id === ID.drum) return at(m.data, X.EDIT) && m.data.slice(2).some((v) => v) ? X.cleanDrum(m.data.slice(2)) : null;
      if (m?.id !== ID.drumParam || X.paramAt(m.data) >= X.DRUM) return null;
      const out = Uint8Array.from(d); out[X.paramAt(m.data)] = m.data[3]; return out;
    },
    actions: [{ label: 'Init', title: 'The unit\'s own starting drum map', run: (api) => { const d = X.initDrum(); api.setData(d); api.send(M.drum(dev(api.ctx), X.EDIT, d)); } }],
    slots: {
      label: 'Drum maps', banks: [[0, 'Bank D'], [1, 'Card (E)']], count: (b) => (b ? 10 : 20), slotLabel: X.drumSlot, name: drumName, writable: () => true, autoNames: [0],
      recall: () => null,
      fetchName: async (api, b, i) => drumName(X.cleanDrum(await rawDrum(api, [b, i]))),
      play: async (api, b, i) => { await drumObj.slots.fetch(api, b, i); },
      fetch: async (api, b, i) => { const d = X.cleanDrum(await rawDrum(api, [b, i])); if (await playingDrum(api)) api.send(M.drum(dev(api.ctx), X.EDIT, d)); return d; },
      store: (b, i, ctx, d) => M.drum(dev(ctx), [b, i], d),
      stored: readBack(ID.drum, M.drumReq, X.cleanDrum, 0),
    },
    toCommon: o.translate.drumToCommon, fromCommon: o.translate.drumFromCommon,
  };

  // ------------------------------------------------------------------ settings
  const globalObj = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: X.GLOBAL, init: X.initGlobal, params: P.GLOBAL_PARAMS, cols: 3, autoLoad: true, namesFrom: [],
    fetch: async (api) => X.cleanGlobal(await readGlobal(api)),
    sendParam: (p, _v, d, ctx) => { if (p.offset === AT.link) unit.link = d[AT.link]; return M.globalParam(dev(ctx), p.offset, d[p.offset]); },
    sendAll: { label: 'Send to unit', title: 'Replace the unit\'s settings, its device ID too', build: (d, ctx) => M.global(dev(ctx), d) },
    toSyx: (d, ctx) => M.global(dev(ctx), d),
    fromSyx: oneOf(ID.global, X.cleanGlobal),
    receive: (raw, d) => {
      const m = X.parse(raw);
      if (m?.id === ID.global) return X.cleanGlobal(m.data);
      if (m?.id !== ID.globalParam || X.paramAt(m.data) >= X.GLOBAL) return null;
      const out = Uint8Array.from(d); out[X.paramAt(m.data)] = m.data[2]; return out;
    },
  };

  // what a model has besides: { objects, kinds, dump }
  const extra = o.extra?.({ ask, dev, unit, readMode, readMulti, readBack, oneOf, at, same, place, field, nameKeys, forget, step: (...x) => step(...x), bank: (...x) => bank(...x) }) ?? {};

  // ------------------------------------------------------------------ files and dumps
  const KIND = {
    [ID.sound]: { object: 'sound', label: 'Sound', slot: X.soundSlot, clean: X.cleanSound, name: soundName, ask: M.soundReq, req: ID.soundReq, inUnit: 2 },
    [ID.multi]: { object: 'multi', label: 'Multi', slot: X.multiSlot, clean: X.cleanMulti, name: multiName, ask: M.multiReq, req: ID.multiReq, inUnit: 0 },
    [ID.drum]: { object: 'drum', label: 'Drum map', slot: X.drumSlot, clean: X.cleanDrum, name: drumName, ask: M.drumReq, req: ID.drumReq, inUnit: 0 },
    ...(extra.kinds ?? {}),
  };
  const REQUESTED = Object.fromEntries(Object.entries(KIND).map(([id, k]) => [k.req, Number(id)]));
  const where = ([b, n], k) => (b === 0x20 ? 'edit buffer' : b === 0x30 ? `of instrument ${n + 1}` : k.slot(b, n));

  const libraryItems = (msgs) => msgs.map((r, i) => {
    const m = X.parse(r);
    const k = KIND[m?.id];
    if (k) { const data = k.clean(m.data.slice(2)); return { key: `${i}`, label: `${k.label} ${where(m.data, k)}`, name: k.name(data), object: k.object, data, msgs: [r] }; }
    if (m?.id === ID.global) return { key: `${i}`, label: 'Global settings', name: 'Global settings', object: 'global', data: X.cleanGlobal(m.data), msgs: [r] };
    return { key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] };
  });

  const TEXT = {
    [ID.globalReq]: () => 'request settings', [ID.modeReq]: () => 'request mode', [ID.global]: () => 'settings', [ID.mode]: ([v]) => (v & 1 ? `Multi mode, instrument ${(v >> 1) + 1}` : 'Sound mode'),
    [ID.soundParam]: (d) => `sound parameter ${X.paramAt(d.slice(1))} = ${d[3]} (instrument ${d[0] + 1})`,
    [ID.multiParam]: (d) => `multi parameter ${X.paramAt(d)} = ${d[2]}`, [ID.drumParam]: (d) => `drum map parameter ${X.paramAt(d)} = ${d[3]}`, [ID.globalParam]: (d) => `global parameter ${X.paramAt(d)} = ${d[2]}`,
  };
  function describe(raw) {
    const m = X.parse(raw);
    if (!m) return null;
    const k = KIND[m.id];
    if (k) return `${o.name} ${k.label.toLowerCase()} ${where(m.data, k)} "${k.name(m.data.slice(2))}"`;
    const q = KIND[REQUESTED[m.id]];
    return `${o.name} ${q ? `request ${q.label.toLowerCase()} ${where(m.data, q)}` : TEXT[m.id]?.(m.data) ?? 'message'}`;
  }
  const stored = (m) => m?.id in KIND && m.data[0] < 0x20;
  const isDump = (raw) => { const m = X.parse(raw); return !!m && (m.id in KIND || m.id === ID.global); };

  // Measured in the units' own systems. A store writes the flash memory after the message, deaf meanwhile (o.storeGap); a stored multi
  // first takes the unit into Multi mode. A multi sent to the edit buffer loads its sixteen sounds in 165 ms, over changes sent
  // meanwhile; a request that takes the unit from Sound to Multi mode does so in 450 ms. Another mode is taken up after 20 to 60 ms.
  // Changes, edit buffers of sounds and drum maps, program changes and settings need no pause.
  function gapAfter(b) {
    const m = X.parse(b);
    if (m?.id === ID.multi) return 300;
    if (m?.id === ID.multiReq) return at(m.data, X.EDIT) || at(m.data, [0, 0]) ? 500 : 0;
    if ([ID.soundParam, ID.multiParam, ID.drumParam].includes(m?.id)) return o.changeGap ?? 0;
    return stored(m) ? o.storeGap : m?.id === ID.mode ? 150 : 0;
  }

  // A dump sent back from the library: each part stored in the unit is read again and compared (TIDYING). Card places are not asked for.
  const expected = new Map();
  const keyOf = (id, d) => `${id}:${d[0]}:${d[1]}`;
  function rewriteOnSend(bytes, ctx) {
    const m = X.parse(bytes);
    if (m?.id === ID.multi) unit.multi = true; else if (m?.id === ID.global) unit.multi = null;
    if (!stored(m) || m.data[0] > KIND[m.id].inUnit) return null;
    expected.set(keyOf(m.id, m.data), Uint8Array.from(m.data.slice(2)));
    return [Uint8Array.from(bytes), KIND[m.id].ask(dev(ctx), [...m.data.slice(0, 2)])];
  }
  function awaitOnSend(bytes) {
    const q = X.parse(bytes);
    const id = REQUESTED[q?.id];
    const want = id !== undefined && expected.get(keyOf(id, q.data));
    if (!want) return null;
    return { timeout: TIDYING, answer: (raw) => { const m = X.parse(raw); return m?.id === id && at(m.data, q.data); }, ok: (raw) => kept(id, X.parse(raw).data.slice(2), want) };
  }

  const step = (entry, label, bytes, accept, more) => ({ entry, label, group: entry, bytes, accept: (raw) => { const m = X.parse(raw); return !!m && accept(m); }, expect: 1, timeout: 1500, seconds: 0.2, ...more });
  const bank = (id, b, count, entry, more = {}, first = 0) => Array.from({ length: count }, (_, k) => first + k).map((n) => step(entry, `${KIND[id].label} ${KIND[id].slot(b, n)}`, (ctx) => KIND[id].ask(dev(ctx), [b, n]), (m) => m.id === id && at(m.data, [b, n]), more));
  const CARD = { group: 'Memory card', optional: true, silentOk: true, timeout: 700 };

  return {
    gapAfter,
    simulate: o.simulate,
    coverage: o.coverage,
    sysex: { manufacturer: [0x3e], deviceIdDefault: 0x7f },
    describe, recognise: isDump, isOwn: isDump, isRequest: (raw) => { const m = X.parse(raw); return !!m && m.id < 0x10; },
    identity: o.identity,
    ...(o.deviceIds ? { deviceIds: o.deviceIds } : {}),
    libraryItems, rewriteOnSend, awaitOnSend,
    objects: [soundObj, multiObj, drumObj, ...(extra.objects ?? []), globalObj],
    requests: [
      { label: 'Current sound', bytes: (ctx) => M.soundReq(dev(ctx), X.EDIT) }, { label: 'Current multi', bytes: (ctx) => M.multiReq(dev(ctx), X.EDIT) }, { label: 'Current drum map', bytes: (ctx) => M.drumReq(dev(ctx), X.EDIT) },
      { label: 'Global settings', bytes: (ctx) => M.globalReq(dev(ctx)) }, { label: 'Mode', bytes: (ctx) => M.modeReq(dev(ctx)) },
    ],
    fullDump: [
      step('Global settings', 'Global settings', (ctx) => M.globalReq(dev(ctx)), (m) => m.id === ID.global),
      ...[0, 1, 2].flatMap((b) => bank(ID.sound, b, 100, `Sounds ${X.BANKS[b]}`)), ...bank(ID.drum, 0, 20, 'Drum maps'), ...(extra.dump?.() ?? []), ...bank(ID.multi, 0, 100, 'Multis'),
      ...bank(ID.sound, 3, 100, 'Card sounds', CARD), ...bank(ID.drum, 1, 10, 'Card drum maps', CARD), ...bank(ID.multi, 1, 10, 'Card multis', CARD), ...(extra.cardDump?.(CARD) ?? []),
    ],
    /** Reading multis left the unit in Multi mode: back to the mode the settings say it was in. */
    afterFullDump: ({ ctx, results, send }) => {
      const g = results.find((r) => r.label === 'Global settings')?.messages?.map((m) => X.parse(m)).find((m) => m?.id === ID.global)?.data;
      if (g && !(g[AT.mode] & 1)) send(M.mode(dev(ctx), (g[AT.inst] & 15) << 1));
    },
    _unit: unit,
  };
}
