// A simulated XG unit (the demo and the tests): identity, XG requests, parameter changes and bulk dumps, with the ranges and
// the couplings of the operating systems as the interpreters showed them (docs/devices/yamaha-qy700.md, yamaha-mu50.md):
// bank MSB and LSB wait for the program; a kit puts a NORMAL part back into its last drum mode and loads the drum
// setup of that mode; a part mode brings back the voice last used with it; an effect type loads its parameters; element
// reserve stops at 32 in all.

/** X: the unit's tables (xgCore) with the core's constants; name: the XG name; identity: the reply from the model bytes on;
 *  fixed(key, at): places that keep their value; more(message, mem): the unit's own messages first (null: not one);
 *  refuse: the MU family's way: an element reserve over the sum is not taken (else: lowered to it), and the note limits push
 *  each other (unless pushLimits is false); firstKit, firstDrumMode: what a part that never was a drum part gets with the mode DRUM, with a kit;
 *  couple(key, at, data, mem): a change the unit takes in its own way (true: done);
 *  reserve: the most element reserves in all, or of each reservePool parts; drumModes: [[part, mode a kit puts it into]...], where it is not firstDrumMode;
 *  kitFor(mem, msb, pgm): the kit whose settings are loaded, where it is another one;
 *  sharedKits: a kit chosen on one part of a drum setup is the kit of all its parts. */
export function xgSimulator({ X, name, nameSize = 16, identity, fixed = () => false, more = null, refuse = false, firstKit = [0, 0, 0], firstDrumMode = 0, sharedKits = false, couple = () => false, reserve = 32, drumModes = [], pushLimits = refuse, kitFor = (_mem, msb, pgm) => [msb, pgm], reservePool = 0 }) {
  const BOUND = new Map();
  const SETUPS = X.SETUPS ?? 2;
  for (const key of Object.keys(X.INIT)) for (const p of X.PARAMS[key]) {
    if (p.get || p.nibbles || p.dynamic) continue;
    const v = p.options ? p.options.map(([x]) => x) : null;
    BOUND.set(`${key}:${p.offset}`, v ? [Math.min(...v), Math.max(...v)] : [p.min, p.max]);
  }

  // where each effect parameter lies: { kind, i (0-15), bytes }
  const FX_PLACE = new Map(['reverb', 'chorus', 'variation'].flatMap((kind) => X.PARAMS.effects.filter((p) => p.key.startsWith(`${kind}P`) && /P\d+$/.test(p.key)).map((p) => [p.offset, { kind, i: Number(p.key.match(/\d+$/)[0]) - 1, bytes: p.size }])));

  return function simulator() {
    const mem = Object.fromEntries(Object.entries(X.INIT).map(([k, f]) => [k, f()]));
    const wait = Array.from({ length: X.PARTS }, () => ({ msb: null, lsb: null })); // a bank not used by a program yet
    // what the OS keeps by part mode: each part's last voice (NORMAL) and kit (DRUM), each drum setup's kit, and the last drum
    // mode of a part (a kit chosen in NORMAL goes back to it)
    const kept = Array.from({ length: X.PARTS }, () => ({ voice: [0, 0, 0], kit: firstKit, drumMode: firstDrumMode }));
    kept[9].drumMode = 2;
    for (const [p, m] of drumModes) kept[p].drumMode = m;
    const setupKit = Array.from({ length: SETUPS }, () => [127, 0, 0]);
    let xgOut = true; // the panel's XG Parameter OUT holds this port

    const shareKit = (d, p) => { for (let q = 0; q < X.PARTS; q++) if (d[q * X.PART_SIZE + 7] === d[p * X.PART_SIZE + 7]) d.set(d.slice(p * X.PART_SIZE + 1, p * X.PART_SIZE + 4), q * X.PART_SIZE + 1); };
  /** The sum of the element reserves of the other parts. */
  const others = (p) => Array.from({ length: X.PARTS }, (_, i) => (i === p || (reservePool && Math.floor(i / reservePool) !== Math.floor(p / reservePool)) ? 0 : mem.parts[i * X.PART_SIZE])).reduce((s, x) => s + x, 0);
  const loadKit = (p) => { const o = p * X.PART_SIZE, m = mem.parts[o + 7]; if (m > 1) X.loadKit(mem.drums, m - 2, ...kitFor(mem, mem.parts[o + 1], mem.parts[o + 3])); };
    function program(p, pgm) {
      const o = p * X.PART_SIZE, d = mem.parts;
      const msb = wait[p].msb ?? d[o + 1], lsb = wait[p].lsb ?? d[o + 2];
      wait[p] = { msb: null, lsb: null };
      d[o + 1] = msb; d[o + 2] = lsb;
      if (X.isKitBank(msb)) {
        if (X.KITS.some((k) => k.msb === msb && k.pgm === pgm)) d[o + 3] = pgm;
        if (!d[o + 7]) d[o + 7] = kept[p].drumMode;
        const now = [msb, lsb, d[o + 3]];
        if (d[o + 7] === 1) kept[p].kit = now; else if (d[o + 7] > 1) { setupKit[d[o + 7] - 2] = now; if (sharedKits) shareKit(d, p); }
        loadKit(p);
      } else { d[o + 3] = pgm; d[o + 7] = 0; kept[p].voice = [msb, lsb, pgm]; }
    }
    function mode(p, v) {
      const o = p * X.PART_SIZE, d = mem.parts;
      const now = Math.min(SETUPS + 1, v);
      d[o + 7] = now;
      if (now) kept[p].drumMode = now;
      d.set(now === 0 ? kept[p].voice : now === 1 ? kept[p].kit : setupKit[now - 2], o + 1);
    }
    function put(place, data) {
      const { key } = place;
      let { at } = place;
      if (couple(key, at, data, mem)) return;
      if (key === 'parts' && data.length === 1) {
        const p = Math.floor(at / X.PART_SIZE), a = at % X.PART_SIZE, v = data[0];
        if (a === 1) { wait[p].msb = v; return; }
        if (a === 2) { wait[p].lsb = v; return; }
        if (a === 3) { program(p, v); return; }
        if (a === 7) { mode(p, v); return; }
        if (a === 0) { const room = reserve - others(p); if (v <= room) mem.parts[at] = v; else if (!refuse) mem.parts[at] = room; return; }
        if (a === 4) { mem.parts[at] = v >= X.PARTS ? 127 : v; if (refuse) mem.parts[at + 0x63] = 0; return; }
        if (pushLimits && (a === 0x0f || a === 0x10)) { const o = at - a; mem.parts[at] = v; if (mem.parts[o + 0x0f] > mem.parts[o + 0x10]) mem.parts[o + (a === 0x0f ? 0x10 : 0x0f)] = v; return; }
        if (a === 9 || a === 10) return; // detune takes its two halves together
      }
      if (key === 'effects' && [0, 0x20, 0x40].includes(at)) {
        if (data.length < 2) return;
        const kind = { 0: 'reverb', 0x20: 'chorus', 0x40: 'variation' }[at];
        const probe = Uint8Array.from(mem.effects); probe[at] = data[0]; probe[at + 1] = data[1];
        const t = X.typeOf(kind, probe);
        mem.effects = probe;
        if (t?.[3]) { X.loadType(kind, t, mem.effects); return; }
        mem.effects.set([0, 0], at); // a type it does not take (CANYON): NO EFFECT
        X.loadType(kind, X.typeOf(kind, mem.effects), mem.effects);
        return;
      }
      const fx = key === 'effects' && FX_PLACE.get(at);
      if (fx) {
        if (data.length < fx.bytes) return; // two bytes or nothing
        const spec = X.fxParam(fx.kind, X.typeOf(fx.kind, mem.effects), fx.i);
        let v = fx.bytes === 2 ? data[0] * 128 + data[1] : data[0];
        if (spec && !spec.free) v = Math.max(spec.min ?? spec.options[0][0], Math.min(spec.max ?? spec.options.at(-1)[0], v));
        mem.effects.set(fx.bytes === 2 ? [v >> 7, v & 127] : [v], at);
        return;
      }
      if (key === 'system' && at < 4 && data.length < 4) return;
      for (const v of data) {
        if (!fixed(key, at)) { const b = BOUND.get(`${key}:${at}`); mem[key][at] = b ? Math.max(b[0], Math.min(b[1], v)) : v; }
        at++;
      }
    }

    return {
      mem,
      /** The panel's XG Parameter OUT: false: requests stay unanswered. */
      set xgOut(on) { xgOut = on; },
      handle(raw) {
        const d = Array.from(raw);
        if (d[0] !== 0xf0) return null;
        const own = more?.(d, mem);
        if (own) return own;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x7f, 0x06, 0x02, 0x43, 0x00, 0x41, ...identity, 0xf7]];
        if (!X.isXg(d) && !(d[1] === 0x43 && d[3] === X.XG)) return null;
        const ctx = { deviceId: d[2] & 15 };
        if ((d[2] & 0xf0) === 0x20) {
          if (!xgOut || d.length !== 8) return [];
          const addr = d.slice(4, 7);
          if (addr[0] === 1 && !addr[1] && !addr[2]) return [X.xgBulk(ctx, [1, 0, 0], [...name.padEnd(nameSize)].map((c) => c.charCodeAt(0)))];
          for (const [key, blocks] of Object.entries(X.BLOCKS)) for (const b of blocks) {
            if (!b.addr.every((x, i) => x === addr[i])) continue;
            const at = b.unread ? 0x30 : b.at; // variation 11-16: the chorus's
            return [X.xgBulk(ctx, addr, Array.from(mem[key].subarray(at, at + b.size)))];
          }
          return [];
        }
        const m = X.parseXg(d);
        const place = m && X.placeOf(m.addr);
        if (!place) return [];
        if (!m.bulk) put(place, m.data);
        else {
          let at = place.at;
          const no = refuse && place.key === 'parts' && at < X.PARTS * X.PART_SIZE && at % X.PART_SIZE === 0 && m.data[0] > reserve - others(at / X.PART_SIZE) ? at : -1; // a reserve over the sum
          for (const v of m.data) { if (at !== no && !fixed(place.key, at) && at < mem[place.key].length) mem[place.key][at] = v; at++; }
        }
        return [];
      },
    };
  };
}
