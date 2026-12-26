// A Sound Canvas editor (roland-sc-common.js) for a unit that takes GS SysEx and never sends any: Roland KR-370, MT-120.
// The pages start at the GS reset's values and follow what was sent; nothing here ever asks the unit.
//
//   oneWay(SC, {
//     name          the model
//     build         { objectKey: (data, ctx) => messages } in place of the shared whole sends
//     unnamed       keys of the objects without a name on the unit
//     asWrite       the unit takes a data request for a write (the demo unit does the same)
//     bulks         the unit takes the 48 and 49 bulks
//     keepsMap2     a GS reset leaves drum map 2 as it is when no part plays it (KR-370): the button gives it to part 1 first
//     freeMap       the values a drum map takes when its last part leaves it (Atelier AT-300)
//   }) -> { def, everything, follow }

import { dt1, parseDt1 } from '../../core/midi/roland.js';
import { GS_MODEL, PART_SIZE, MAP_SIZE, DRUMS_SIZE } from './roland-gs.js';

const KEYS = ['gsSystem', 'gsParts', 'gsDrums'];

export function oneWay(SC, { name, build = {}, unnamed = [], asWrite = false, bulks = true, keepsMap2 = false, freeMap = null }) {
  const { GS } = SC, flat = (f) => (d, ctx) => f(d, ctx).flat();

  // ------------------------------------------------------------------ the pages: what it holds after a GS reset, and what was sent since
  const mapsInUse = (parts) => { const f = Array.from({ length: 16 }, (_, b) => parts[b * PART_SIZE + 5] & 0x30); return [f.includes(0x30), f.includes(0x10)]; }, played = new WeakMap(); // the maps that parts of the unit play
  const map2Free = (parts) => !!parts && !Array.from({ length: 16 }, (_, b) => parts[b * PART_SIZE + 5] & 0x30).includes(0x10);
  const initPages = (g, reset = false) => {
    const map2 = reset && keepsMap2 && map2Free(g.objectData.gsParts) ? g.objectData.gsDrums?.slice(MAP_SIZE) : null;
    for (const o of def.objects) { const d = o.init(); if (map2 && o.key === 'gsDrums') d.set(map2, MAP_SIZE); g.setObjectData(o.key, d); }
    played.set(g, mapsInUse(g.objectData.gsParts));
  };
  /** After a message: a GS reset sets every page back; a drum part's kit brings its own values into the map. */
  function sent(g, raw) {
    const p = parseDt1(raw, GS_MODEL, 3); if (!p?.ok || p.addr[0] !== 0x40) return;
    if (!p.addr[1] && p.addr[2] === 0x7f) { initPages(g, true); return; }
    const parts = g.objectData.gsParts, b = p.addr[1] & 15;
    if ((p.addr[1] & 0xf0) === 0x10 && p.addr[2] === 0x15 && parts) { // a part takes or leaves a drum map
      const d = Uint8Array.from(parts); GS.PARTS.find((x) => x.block === b && x.mid === 0x10 && x.a === 0x15).wire.put(d, p.data);
      if (d[b * PART_SIZE + 5] !== parts[b * PART_SIZE + 5]) g.setObjectData('gsParts', d);
      const before = played.get(g) ?? [], now = mapsInUse(d); played.set(g, now);
      if (freeMap) for (const m of [0, 1]) if (before[m] && !now[m]) { const maps = Uint8Array.from(g.objectData.gsDrums ?? new Uint8Array(DRUMS_SIZE)); maps.set(freeMap, m * MAP_SIZE); g.setObjectData('gsDrums', maps); }
      return;
    }
    if ((p.addr[1] & 0xf0) !== 0x10 || p.addr[2] || p.data.length < 2 || !parts) return;
    const flags = parts[b * PART_SIZE + 5], values = flags & 0x10 ? GS.kitValues(p.data[1]) : null; if (!values) return;
    const d = Uint8Array.from(g.objectData.gsDrums ?? new Uint8Array(DRUMS_SIZE)); d.set(values, flags & 0x20 ? 0 : MAP_SIZE); g.setObjectData('gsDrums', d);
  }
  const heard = new WeakMap();
  function follow(g) {
    if (!g?.transport?.on || heard.get(g) === g.transport) return;
    heard.set(g, g.transport);
    g.transport.on('traffic', (e) => { if (e.dir === 'out' && heard.get(g) === g.transport) sent(g, e.data); });
    if (!KEYS.some((k) => g.objectData[k])) initPages(g);
  }

  // ------------------------------------------------------------------ actions, objects
  const resetMessages = (ctx) => (keepsMap2 ? [dt1(GS_MODEL, ctx?.deviceId ?? 0x10, [0x40, 0x11, 0x15], [2]), dt1(GS_MODEL, ctx?.deviceId ?? 0x10, [0x40, 0x11, 0], [0, 0]), GS.reset(ctx)] : [GS.reset(ctx)]);
  const RESET = {
    label: 'GS reset', title: 'The unit and these pages go to the same starting values', sends: true,
    run: async (api) => { if (!(await api.confirm('GS reset', `Every part, drum map and effect of the ${name} goes back to its starting value. The pages here follow.`, 'Reset'))) return false; api.send(resetMessages(api.ctx)); return true; },
  };
  const everything = (g) => KEYS.flatMap((k) => { const o = def.objects.find((x) => x.key === k); return o.sendAll.build(g.objectData[k] ?? o.init(), g.ctx); });
  const ALL = { label: 'Send everything', title: `All three pages, for example after switching the ${name} on`, sends: true, run: async (api) => { api.send(everything(api.g)); return true; } };
  const NOTE = `The ${name} cannot send its settings. Click GS reset to start with the values shown here.`;
  const objects = SC.def.objects.map((o) => {
    const x = { ...o, note: o.note ? `${NOTE} ${o.note}` : NOTE, actions: [RESET, ALL] };
    delete x.fetch; delete x.autoLoad;
    if (x.sendAll) x.sendAll = { ...o.sendAll, memory: false }; // nothing is kept at power off
    if (build[o.key]) { x.sendAll = { ...x.sendAll, build: build[o.key] }; x.toSyx = flat(build[o.key]); }
    if (unnamed.includes(o.key)) { delete x.nameField; delete x.setName; }
    return x;
  });

  // ------------------------------------------------------------------ demo unit: nothing is ever answered
  function simulate() {
    const u = SC.def.simulate();
    return {
      state: u.state,
      handle(b) {
        const take = b[4] === 0x12 || (asWrite && b[4] === 0x11);
        const p = b[0] === 0xf0 && b[1] === 0x41 && b[2] === u.state.device && b[3] === GS_MODEL[0] && take ? { addr: Array.from(b.slice(5, 8)), data: Array.from(b.slice(8, -2)) } : null;
        if (p && (bulks || (p.addr[0] !== 0x48 && p.addr[0] !== 0x49))) {
          const map2 = keepsMap2 && p.addr[0] === 0x40 && !p.addr[1] && p.addr[2] === 0x7f && map2Free(u.state.gs.parts) ? u.state.gs.drums.slice(MAP_SIZE) : null;
          u.state.gs.write(p.addr, p.data); if (map2) u.state.gs.drums.set(map2, MAP_SIZE);
        }
        return null;
      },
    };
  }

  const def = {
    ...SC.def, simulate, objects, fullDump: [], requests: [],
    status: (g) => { follow(g); return []; },
    link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'pc', 'notes', 'bend'], note: `The ${name} does not send its sound settings: its MIDI OUT carries what you play.` }),
    linkNeeds: { reply: `a unit that sends its settings, which the ${name} does not` },
  };
  delete def.probe;
  return { def, everything, follow, resetMessages };
}

/** Limits of the GS sound parts of players and pianos: a voice reserve of 24 for one part, controller numbers up to 95. */
export function pianoLimits(GS, voices = 28) {
  const PART_VOICES = 24, LAST_CC = 95;
  for (const p of GS.SYSTEM) if (p.group === 'Voice reserve' && p.key.startsWith('reserve')) { const free = p.dynamic; p.max = Math.min(PART_VOICES, voices); p.dynamic = (d) => ({ max: Math.min(PART_VOICES, free(d).max) }); }
  for (const p of GS.PARTS) if (p.mid === 0x10 && (p.a === 0x1f || p.a === 0x20)) p.max = LAST_CC;
}
