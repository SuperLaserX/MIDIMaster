// TC Electronic G-Major and G-Major 2: messages, memory, values and the simulator. Proven with the OS of each unit in an emulator; see
// docs/devices/tcelectronic-gmajor.md.
//
// A preset of the unit is 167 words of 24 bits: its number, 20 characters, 32 modifier words, one word with the routing, the output level and the
// two relays, the tempo, then seven blocks of 16 values. The editor keeps the characters as bytes and the other 146 words as three bytes each, with
// everything the unit had in them: the unit limits a value when it uses it, and so do val() and the controls.
export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]);
export const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);
export const NAME = 20, WORDS = 146, SIZE = NAME + 3 * WORDS, FACTORY = 100, USERS = 100, MODS = 32;
export const AT = { mod: 0, flags: 32, tempo: 33, blocks: 34 }, OFF = 15;
/** The blocks: key, name, the word of its first modifier. */
export const BLOCK = [['com', 'Compressor'], ['flt', 'Filter and modulation', 0], ['pit', 'Pitch', 5], ['cho', 'Chorus and flanger', 13], ['dly', 'Delay', 20], ['rev', 'Reverb', 30], ['ng', 'Noise gate']].map(([key, name, first]) => ({ key, name, first }));
export const COM = 0, FLT = 1, PIT = 2, CHO = 3, DLY = 4, REV = 5, NG = 6;

export const word = (d, i) => { const o = NAME + 3 * i; return d[o] << 16 | d[o + 1] << 8 | d[o + 2]; }, setWord = (d, i, v) => { const o = NAME + 3 * i; d[o] = v >> 16 & 255; d[o + 1] = v >> 8 & 255; d[o + 2] = v & 255; };
const signed24 = (v) => (v & 0x800000 ? v - 0x1000000 : v), place = (k, i) => AT.blocks + 16 * k + i;
/** A value of a block as the unit uses it. */
export const val = (d, k, i, min, max) => clampTo(signed24(word(d, place(k, i))), min, max), setVal = (d, k, i, v) => setWord(d, place(k, i), v & 0xffffff);
/** Bits of a word: low bit and width. */
export const bits = (d, i, at, n) => word(d, i) >> at & (1 << n) - 1, setBits = (d, i, at, n, v) => { const m = (1 << n) - 1 << at; setWord(d, i, word(d, i) & ~m | v << at & m); };
export const MOD = { source: [0, 3], min: [3, 7], mid: [10, 7], max: [17, 7] }, NO_MOD = 100 << 17 | 50 << 10;

// ------------------------------------------------------------------ names
const charOf = (c) => (c < 32 || c > 126 ? 32 : c), textBytes = (t) => Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => charOf(c.charCodeAt(0)));
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(0, NAME), charOf)).trim(), setName = (d, t) => { d.set(textBytes(t), 0); return d; };

/** The unit says no: there is no such preset. */
export const isRefusal = (b, id) => equal(b, [0xf0, 0x7e, id, 0x7e, 0, 0xf7]);
const HEAD = [0xf0, 0x00, 0x20, 0x1f]; export const idOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f, sum = (a) => a.reduce((x, v) => x + v, 0) & 127;

/** The functions that need the model: model byte, version bytes of the identity reply, does it listen to ID 127, the rows of the blocks, how many algorithms each block has, first flag bits and values, demo presets. */
export function gmajorModel({ MODEL, VERSION, BROADCAST = false, FLAGS, BLOCKS, ALGORITHMS, INIT, DEMO }) {
  const algorithm = (d, k) => (ALGORITHMS[k] ? val(d, k, 0, 0, ALGORITHMS[k] - 1) : 0), isOn = (d, k) => !val(d, k, OFF, 0, 1), setOn = (d, k, v) => setVal(d, k, OFF, v ? 0 : 1);
  /** The rows of BLOCKS that the algorithm of now has. movable: those with a modifier; a row without a label is a place that has one and no use. */
  const rowsOf = (d, k) => { const s = algorithm(d, k); return BLOCKS[k].filter((r) => r[1] && r[5].includes(s)); }, movableIn = (k, s) => BLOCKS[k].filter((r) => (r[6] === 1 ? r[5] : r[6] || []).includes(s)), movable = (d, k) => movableIn(k, algorithm(d, k));
  /** Another algorithm. The places have another meaning then: what it cannot have there becomes a plain value, so an old frequency does not become a note length. */
  const PLAIN = { Tempo: 0, 'Highest frequency': 50 };
  function setAlgorithm(d, k, s) { setVal(d, k, 0, clampTo(s, 0, ALGORITHMS[k] - 1)); for (const [i, label, , min, max] of rowsOf(d, k)) { const v = signed24(word(d, place(k, i))); if (v < min || v > max) setVal(d, k, i, PLAIN[label.replace(/ \d$/, '')] ?? clampTo(v, min, max)); } if (k === PIT) limitFeedback(d); }
  /** In the pitch shifter the unit has room for 100% of feedback in all: it lowers Feedback 1 when Feedback 2 leaves less. Only in the preset that plays; a stored one keeps its bytes. */
  const SHIFTER = 3, FEEDBACK = [7, 8], room = (d) => 100 - val(d, PIT, FEEDBACK[1], 0, 100), limitFeedback = (d) => { if (algorithm(d, PIT) === SHIFTER && val(d, PIT, FEEDBACK[0], 0, 100) > room(d)) setVal(d, PIT, FEEDBACK[0], room(d)); return d; };
  function initPreset(name = 'Init') {
    const d = setName(new Uint8Array(SIZE), name), set = (k, l) => { for (const [i, v] of Object.entries(l)) setVal(d, k, +i, v); }; range(MODS).forEach((i) => setWord(d, i, NO_MOD)); setWord(d, AT.flags, FLAGS | 100 << 2); setWord(d, AT.tempo, 500);
    BLOCKS.forEach((rows, k) => rows.forEach(([i, label, , min, max]) => label && setVal(d, k, i, clampTo(0, min, max)))); range(7).forEach((k) => setOn(d, k, false));
    INIT.forEach((l, k) => set(k, l)); return d;
  }

  // ------------------------------------------------------------------ messages
  const msg = (id, ...a) => Uint8Array.from([...HEAD, id, MODEL, ...a, 0xf7]);
  /** A preset for place n: 1-100 factory, 101-200 user, 0 the edit buffer. */
  function presetMessage(id, n, d) { const w = range(WORDS).flatMap((i) => { const v = word(d, i); return [v & 127, v >> 7 & 127, v >> 14 & 127, v >> 21 & 7]; }); return msg(id, 0x20, n & 127, n >> 7, ...textBytes(String.fromCharCode(...d.slice(0, NAME))), ...w, sum(w)); }
  const request = (id, n) => msg(id, 0x45, n & 127, n >> 7);
  const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === MODEL && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
  /** {what: preset, ask, test, broken, other; id, n, data}. */
  function parse(raw) {
    if (!isOurs(raw)) return null; const op = raw[6], a = Array.from(raw.slice(7, -1)), id = raw[4], n = a[0] | a[1] << 7;
    if (op === 0x45) return a.length === 2 ? { what: 'ask', id, n } : { what: 'broken', id }; if (op === 0x7e || op === 0x52) return { what: op === 0x7e ? 'test' : 'update', id }; if (op !== 0x20) return { what: 'other', id, op };
    const w = a.slice(22, -1); if (a.length !== 23 + 4 * WORDS || n > FACTORY + USERS || sum(w) !== a[a.length - 1]) return { what: 'broken', id };
    const data = new Uint8Array(SIZE); data.set(a.slice(2, 22), 0); range(WORDS).forEach((i) => setWord(data, i, w[4 * i] | w[4 * i + 1] << 7 | w[4 * i + 2] << 14 | w[4 * i + 3] << 21)); return { what: 'preset', id, n, data };
  }

  // ------------------------------------------------------------------ simulator
  function demoPreset(n) {
    const [name, on, alg] = DEMO[n % 10], d = initPreset(`${name}${n > 9 ? ` ${1 + Math.floor(n / 10)}` : ''}`); on.forEach((k) => setOn(d, k, true)); if (alg) setAlgorithm(d, alg[0], alg[1]); if (n % 10 === 4) { setVal(d, PIT, 1, 700); setVal(d, PIT, 2, 1200); } if (n % 10 === 9) { setVal(d, NG, 4, 1); setVal(d, NG, 6, 3); setVal(d, NG, 12, -4); }
    setVal(d, DLY, 1, 200 + 7 * n); setVal(d, REV, 1, 10 + n % 60); return d;
  }
  /** A unit for demo mode and the tests, by the rules the OS follows. The first ten user places are full, the others empty. */
  function simulate() {
    const st = { id: 0, factory: range(FACTORY).map(demoPreset), user: range(USERS).map((i) => (i < 10 ? setName(demoPreset(9 - i), `My Preset ${i + 1}`) : null)) }; st.edit = Uint8Array.from(st.factory[0]); const held = (n) => (n === 0 ? st.edit : n <= FACTORY ? st.factory[n - 1] : st.user[n - FACTORY - 1]);
    return {
      state: st,
      handle(b) {
        if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1 && (b[2] === 0x7f || b[2] === st.id)) return [Uint8Array.from([0xf0, 0x7e, st.id, 6, 2, 0, 0x20, 0x1f, MODEL, ...VERSION, 0xf7])];
        const m = b[0] === 0xf0 ? parse(b) : null; if (!m || (m.id !== st.id && !(BROADCAST && m.id === 127))) return []; if (m.what === 'ask') { const d = m.n <= FACTORY + USERS && held(m.n); return [d ? presetMessage(st.id, m.n, d) : Uint8Array.from([0xf0, 0x7e, st.id, 0x7e, 0, 0xf7])]; }
        if (m.what === 'preset') { if (!m.n) st.edit = limitFeedback(Uint8Array.from(m.data)); else if (m.n > FACTORY) st.user[m.n - FACTORY - 1] = m.data; } return [];
      },
    };
  }
  return { algorithm, isOn, setOn, rowsOf, movableIn, movable, setAlgorithm, limitFeedback, room, initPreset, msg, presetMessage, request, isOurs, parse, demoPreset, simulate };
}
