// TC Electronic floor units (Nova System, G-Natural): messages, memory, values and the simulator. Proven with the OS in an emulator; see
// docs/devices/tcelectronic-novasystem.md and tcelectronic-gnatural.md.
//
// A preset is 20 characters and words of 24 bits: ten for the whole preset, then blocks of 16. The editor keeps the characters as bytes and each word
// as three bytes, with everything the unit had in them: the unit limits a value when it uses it, and so do val() and the controls.
export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]);
export const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);
export const NAME = 20, FACTORY = 30, USERS = 60, PLACES = FACTORY + USERS, SYSTEM = 129, SYSTEM_SIZE = 3 * SYSTEM;
/** Words of the whole preset. The first is 0: the unit ignores a preset with another value there. */
export const AT = { check: 0, tap: 2, routing: 3, left: 4, right: 5, pedal: 6, min: 7, mid: 8, max: 9, blocks: 10 }, SWITCH = 15;

const signed24 = (v) => (v & 0x800000 ? v - 0x1000000 : v);
/** A signed word at byte o. */
export const wordAt = (d, o) => signed24(d[o] << 16 | d[o + 1] << 8 | d[o + 2]), setWordAt = (d, o, v) => { d[o] = v >> 16 & 255; d[o + 1] = v >> 8 & 255; d[o + 2] = v & 255; };
export const word = (d, i) => wordAt(d, NAME + 3 * i), setWord = (d, i, v) => setWordAt(d, NAME + 3 * i, v);

const charOf = (c) => (c < 32 || c > 126 ? 32 : c), textBytes = (t) => Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => charOf(c.charCodeAt(0)));
/** The name as the unit shows it: a zero ends it, what follows is left over from an older name. */
export const nameOf = (d) => { const c = Array.from(d.slice(0, NAME)), end = c.indexOf(0); return String.fromCharCode(...(end < 0 ? c : c.slice(0, end)).map(charOf)).trim(); }, setName = (d, t) => { d.set(textBytes(t), 0); return d; };
/** Place n (1-30 factory, 31-90 user) as the display writes it: three presets in a bank. */
export const placeName = (n) => { const u = n > FACTORY, i = n - 1 - (u ? FACTORY : 0), bank = Math.floor(i / 3); return `${u ? String(bank).padStart(2, '0') : `F${bank}`}-${i % 3 + 1}`; };

const HEAD = [0xf0, 0x00, 0x20, 0x1f]; export const idOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f, sum = (a) => a.reduce((x, v) => x + v, 0) & 127;
/** The unit says no: there is no such preset. */
export const isRefusal = (b, id) => equal(b, [0xf0, 0x7e, id, 0x7e, 0, 0xf7]);
const packed = (l) => l.flatMap((v) => [v & 127, v >> 7 & 127, v >> 14 & 127, v >> 21 & 7]), unpacked = (a, i) => signed24(a[4 * i] | a[4 * i + 1] << 7 | a[4 * i + 2] << 14 | (a[4 * i + 3] & 7) << 21);

/** Beats of a note length: 1/4 is one beat, D a dotted note, T a triplet. */
export const beats = (t) => { const m = /^1(?:\/(\d+))?([DT])?$/.exec(t); return m ? (4 / Number(m[1] || 1)) * ({ D: 1.5, T: 2 / 3 }[m[2]] ?? 1) : 0; };
/** What the unit makes of a note length: a time in ms, a step of the speed list (80 steps for each factor of 10, the last is 20 Hz). The OS counts a tap time below 200 ms as 200 for a speed, and cuts the step towards the highest one. */
export const noteTime = (tap, b, most) => Math.min(most, Math.floor(tap * b + 1e-6)), noteSpeed = (tap, b) => clampTo(208 + Math.trunc(80 * Math.log10(1000 / (Math.max(200, tap) * b)) - 103.499999), 0, 208);

/**
 * The functions that need the model. MODEL: model byte, VERSION: version bytes of the identity reply, BLOCKS: the rows of the blocks (data file), BLOCK: [{key, name, on: value of the switch for "on"}],
 * NAMES: algorithms of each block, TEXTS, INIT: words of a new preset by block, NOTED: [{k, value, tempo, algs, speed}] the times and speeds with a note length, SELF: algorithms whose speed the unit
 * sets itself when a preset arrives, asleep: those that it leaves alone while the effect is off, SHIFTER: {k, alg, first, second} two feedbacks that have 100% together, DEMO: demo presets.
 * USERS, SYSTEM, placeName: user places, words of the settings, names of the places. SWAP: {k, alg, to}: algorithm alg of block k is not in that block, the block "to" does it. An entry of NOTED with plain: true keeps the tapped time as it is (the unit divides it later) and only when a preset arrives.
 */
export function floorModel({ MODEL, VERSION, BLOCKS, BLOCK, NAMES, TEXTS, INIT, NOTED, SELF, SHIFTER = { k: -1 }, SWAP = null, DEMO, SETTINGS, USERS: USERS_ = USERS, SYSTEM: SYSTEM_ = SYSTEM, placeName: placeName_ = placeName }) {
  const USERS = USERS_, SYSTEM = SYSTEM_, SYSTEM_SIZE = 3 * SYSTEM, PLACES = FACTORY + USERS, placeName = placeName_;
  const WORDS = AT.blocks + 16 * BLOCK.length, SIZE = NAME + 3 * WORDS, place = (k, i) => AT.blocks + 16 * k + i, at = (key) => BLOCK.findIndex((b) => b.key === key);
  /** A value of a block as the unit uses it. */
  const val = (d, k, i, min, max) => clampTo(word(d, place(k, i)), min, max), setVal = (d, k, i, v) => setWord(d, place(k, i), v);
  const algorithm = (d, k) => (NAMES[k].length ? val(d, k, 0, 0, NAMES[k].length - 1) : 0), isOn = (d, k) => (word(d, place(k, SWITCH)) !== 0) === !!BLOCK[k].on, setOn = (d, k, v) => setVal(d, k, SWITCH, v ? BLOCK[k].on : 1 - BLOCK[k].on);
  const rowsOf = (d, k) => { const s = algorithm(d, k); return BLOCKS[k].filter((r) => r[5].includes(s)); }, tapOf = (d) => clampTo(word(d, AT.tap), 100, 3000);
  /** Another algorithm. The places have another meaning then: what it cannot have there becomes a plain value. */
  function setAlgorithm(d, k, s) { const swap = SWAP?.k === k && (algorithm(d, k) === SWAP.alg) !== (s === SWAP.alg); setVal(d, k, 0, clampTo(s, 0, NAMES[k].length - 1)); if (swap) { const [from, to] = s === SWAP.alg ? [k, SWAP.to] : [SWAP.to, k]; setOn(d, to, isOn(d, from)); setOn(d, from, false); } for (const [i, , , min, max] of rowsOf(d, k)) { const v = word(d, place(k, i)); if (v < min || v > max) setVal(d, k, i, clampTo(v, min, max)); } fit(d); }
  /** The pitch shifter has room for 100% of feedback in all: the unit lowers Feedback 1 when Feedback 2 leaves less. Only in the preset that plays; a stored one keeps its bytes. */
  const room = (d) => 100 - val(d, SHIFTER.k, SHIFTER.second, 0, 100), limitFeedback = (d) => { if (SHIFTER.k >= 0 && algorithm(d, SHIFTER.k) === SHIFTER.alg && val(d, SHIFTER.k, SHIFTER.first, 0, 100) > room(d)) setVal(d, SHIFTER.k, SHIFTER.first, room(d)); return d; };
  const noteOf = (d, n) => (n.plain ? +(val(d, n.k, n.tempo, 0, 16) > 0) : beats(TEXTS.tempo[1][val(d, n.k, n.tempo, 0, 16)]));
  /** Sets the times and speeds that have a note length, as the unit does when you choose one. only: one entry of NOTED. */
  function follow(d, only = null, arrives = false) { for (const n of NOTED) { if ((only && n !== only) || (n.plain && !arrives) || !n.algs.includes(algorithm(d, n.k))) continue; const b = noteOf(d, n); if (b) setVal(d, n.k, n.value, n.speed ? noteSpeed(tapOf(d), b) : noteTime(tapOf(d), b, n.most)); } return d; }
  /** What the unit does to a preset that starts to play. tap: the tapped tempo that the unit uses for all presets, 0 when each preset has its own (SETTINGS.tap). */
  function fit(d, tap = 0) { if (tap) setWord(d, AT.tap, tap); for (const n of NOTED) { const own = n.k === SELF.k, alg = algorithm(d, n.k); if (own && SELF.asleep.includes(alg) && !isOn(d, n.k)) continue; if (tap || (own && SELF.algs.includes(alg))) follow(d, n, true); } if (SWAP && algorithm(d, SWAP.k) === SWAP.alg) setOn(d, SWAP.k, false); return limitFeedback(d); }
  function initPreset(name = 'Init') {
    const d = setName(new Uint8Array(SIZE), name); setWord(d, AT.tap, 500); setWord(d, AT.pedal, -1); setWord(d, AT.mid, 50); setWord(d, AT.max, 100);
    BLOCKS.forEach((rows, k) => { rows.forEach(([i, , , min, max]) => setVal(d, k, i, clampTo(0, min, max))); setOn(d, k, false); for (const [i, v] of Object.entries(INIT[k])) setVal(d, k, +i, v); }); return d;
  }

  // ------------------------------------------------------------------ messages
  const msg = (id, ...a) => Uint8Array.from([...HEAD, id, MODEL, ...a, 0xf7]);
  /** A preset for place n: 1-30 factory, then the user places, 0 the edit buffer. The sum counts the words, not the name. */
  function presetMessage(id, n, d) { const w = packed(range(WORDS).map((i) => word(d, i) & 0xffffff)); return msg(id, 0x20, 1, n & 127, n >> 7, ...d.slice(0, NAME).map((c) => c & 127), ...w, sum(w)); }
  function systemMessage(id, d) { const w = packed(range(SYSTEM).map((i) => wordAt(d, 3 * i) & 0xffffff)); return msg(id, 0x20, 2, ...w, sum(w)); }
  const request = (id, n) => msg(id, 0x45, 1, n & 127, n >> 7), systemRequest = (id) => msg(id, 0x45, 2, 0, 0);
  const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === MODEL && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
  /** {what: preset, system, ask, askSystem, test, update, broken, other; id, n, data}. */
  function parse(raw) {
    if (!isOurs(raw)) return null; const op = raw[6], sub = raw[7], a = Array.from(raw.slice(8, -1)), id = raw[4], broken = { what: 'broken', id };
    if (op === 0x45) return a.length !== 2 ? broken : sub === 1 ? { what: 'ask', id, n: a[0] | a[1] << 7 } : sub === 2 ? { what: 'askSystem', id } : broken; if ([0x7e, 0x51, 0x52].includes(op)) return { what: op === 0x7e ? 'test' : 'update', id }; if (op !== 0x20) return { what: 'other', id, op };
    if (sub === 2) { const w = a.slice(0, -1); if (w.length !== 4 * SYSTEM || sum(w) !== a[a.length - 1]) return broken; const data = new Uint8Array(SYSTEM_SIZE); range(SYSTEM).forEach((i) => setWordAt(data, 3 * i, unpacked(w, i))); return { what: 'system', id, data }; }
    const w = a.slice(2 + NAME, -1), n = a[0] | a[1] << 7; if (sub !== 1 || w.length !== 4 * WORDS || n > PLACES || sum(w) !== a[a.length - 1] || w[0] || w[1] || w[2] || w[3]) return broken;
    const data = new Uint8Array(SIZE); data.set(a.slice(2, 2 + NAME), 0); range(WORDS).forEach((i) => setWord(data, i, unpacked(w, i))); return { what: 'preset', id, n, data };
  }

  // ------------------------------------------------------------------ simulator
  function demoPreset(n) { const [name, on, alg] = DEMO[n % DEMO.length], d = initPreset(`${name}${n >= DEMO.length ? ` ${1 + Math.floor(n / DEMO.length)}` : ''}`); on.forEach((key) => setOn(d, at(key), true)); for (const [key, s] of alg ?? []) setAlgorithm(d, at(key), s); setWord(d, AT.tap, 300 + 20 * n); return follow(fit(d)); }
  /** A unit for demo mode and the tests, by the rules the OS follows. The first ten user places are full, the others empty. */
  function simulate() {
    const st = { id: 0, factory: range(FACTORY).map(demoPreset), user: range(USERS).map((i) => (i < 10 ? setName(demoPreset(9 - i), `My Preset ${i + 1}`) : null)), system: SETTINGS.init() }; st.edit = Uint8Array.from(st.factory[0]); const held = (n) => (n === 0 ? st.edit : n <= FACTORY ? st.factory[n - 1] : st.user[n - FACTORY - 1]);
    return {
      state: st,
      handle(b) {
        if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1 && (b[2] === 0x7f || b[2] === st.id)) return [Uint8Array.from([0xf0, 0x7e, st.id, 6, 2, 0, 0x20, 0x1f, MODEL, 0, 0, 0, 0, ...VERSION, 0xf7])];
        const m = b[0] === 0xf0 ? parse(b) : null; if (!m || m.id !== st.id) return []; if (m.what === 'ask') { const d = m.n <= PLACES && held(m.n); return [d ? presetMessage(st.id, m.n, d) : Uint8Array.from([0xf0, 0x7e, st.id, 0x7e, 0, 0xf7])]; }
        if (m.what === 'askSystem') return [systemMessage(st.id, st.system)]; if (m.what === 'system') st.system = m.data; if (m.what === 'preset') { if (!m.n) st.edit = fit(Uint8Array.from(m.data), SETTINGS.tap(st.system)); else if (m.n > FACTORY) st.user[m.n - FACTORY - 1] = m.data; } return [];
      },
    };
  }
  return { USERS, PLACES, SYSTEM, SYSTEM_SIZE, placeName, SWAP, MODEL, BLOCK, BLOCKS, NAMES, TEXTS, NOTED, SELF, SHIFTER, SETTINGS, WORDS, SIZE, at, place, val, setVal, algorithm, isOn, setOn, rowsOf, tapOf, setAlgorithm, room, limitFeedback, noteOf, follow, fit, initPreset, msg, presetMessage, systemMessage, request, systemRequest, isOurs, parse, demoPreset, simulate };
}
