// TC-Helicon VoiceLive 2 (OS 1.5.11), VoiceLive Rack (OS 1.0.09), the units of the VoiceLive Touch and of the Play family: messages, memory, values and the simulator, for a unit given by its product
// number and its table. Proven with the units' own programs in an emulator; see docs/devices/tchelicon-voicelive2.md, tchelicon-voicelive-touch.md and tchelicon-play.md.
//
// F0 00 01 38 <SysEx ID> <product> <command> <data> F7. Numbers travel in groups of seven bits, the high ones first: a preset number as two, a value as
// four (28 bits with sign). A preset has 1 to 10 steps. The edit buffer (preset 0) holds only the step in use.
export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]);
export const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);
export const PRESETS = 400, STEPS = 10, NAME = 15, ANY = 0x7f, ID_OF_UNIT = 855;
/** A preset in the editor: name (15), tags (4), number of steps, the step that is shown, then each step with its values of four bytes. */
export const AT = { tags: 15, count: 19, shown: 20, values: 21 };
const PER = 25;
export const flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m))), idOf = (ctx) => (ctx?.deviceId ?? 0) & 127, HELD = 60;
/** What unit 34 says after a write. */
export const RESULTS = { 1: 'received', 2: 'no such preset', 3: 'could not store', 4: 'made by another software version', 5: 'damaged on the way', 6: 'wrong number of steps', 9: 'a part is missing' };

const get4 = (d, o) => d[o] << 24 | d[o + 1] << 16 | d[o + 2] << 8 | d[o + 3], put4 = (d, o, v) => { d[o] = v >> 24 & 255; d[o + 1] = v >> 16 & 255; d[o + 2] = v >> 8 & 255; d[o + 3] = v & 255; };
export const countOf = (d) => clampTo(d[AT.count] || 1, 1, STEPS), shownOf = (d) => Math.min(d[AT.shown], countOf(d) - 1);
export const tagsOf = (d) => get4(d, AT.tags), setTags = (d, v) => put4(d, AT.tags, v & 0xfffffff);

// ------------------------------------------------------------------ texts
export const textOf = (d) => { let s = ''; for (let i = 0; i < NAME && d[i]; i++) s += String.fromCharCode(d[i]); return s.trimEnd(); };
export const nameOf = (d) => textOf(d) || 'No name';
/** The characters of a name. The unit makes a space of any other. */
export const CHARS = ' !%&\'+-/0123456789=?ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const setName = (d, t, chars = CHARS) => { const s = String(t ?? '').slice(0, NAME).replace(/./gsu, (c) => (chars.includes(c) ? c : ' ')).trimEnd(); range(NAME).forEach((i) => { d[i] = s.charCodeAt(i) || 0; }); return d; };
/** Lists of texts as the display shows them, from the lowest value up. "~before~first~step~count~after" stands for a run of numbers. */
export const unpack = (t) => t.split('|').flatMap((s) => { const m = /^~(.*?)~(-?[\d.]+)~(-?[\d.]+)~(\d+)~(.*)$/.exec(s); if (!m) return [s]; const dec = (m[2].split('.')[1] || '').length; return range(+m[4]).map((i) => `${m[1]}${(+m[2] + i * +m[3]).toFixed(dec)}${m[5]}`); });
/** Frequencies in steps of half a semitone; the unit rounds three of them its own way. */
const ROUNDED = { 140: '1140.3', 194: '5424.4', 237: '18780.3' }, hertz = (v) => `${ROUNDED[v] ?? (20 * 2 ** (v / 24)).toFixed(1)} Hz`;
export const NUMBERS = { raw: (v) => String(v), ms: (v) => `${v} ms` };

const rename = setName;
/** The unit: {name, model, own, PRESET, SETUP, TEXTS}. own: values that a whole edit buffer does not set (NaturalPlay stays that of the preset in use, FX
 *  goes on), so each follows in a message of its own. presets, steps, packets (messages for a step), version and setupVersion: what differs from unit to unit.
 *  sides: {side, per, alone}: the unit has presets A and B; side: the setting that chooses, per: how many presets a side has, alone: the value that a whole edit buffer does not set. It then takes no program change: the two settings choose.
 *  programs: the first program change that chooses a preset, 0 to 127, on a unit without banks.
 *  chars: the characters of a name. plain: a small pedal: one step, messages 45, 15, 20, 21, 13 and 22 only, a device ID of 0 and no other, and a setting that chooses the preset. presets 0: the unit has only a setup. nameless: its edit buffer has no right name. fresh: values of a new preset that the unit works out from others. ids: the settings with the SysEx ID and the preset in use. demo: {presets: [name, values][], tags} of our own for the demo. A parameter is known by its role, the number it has in the VoiceLive 2; from 2000 only the Rack has it. In the Play family a role is a name. */
export function makeUnit({ name: UNIT, model: MODEL, own: ALONE = [], PRESET, SETUP, TEXTS, presets: PLACES = PRESETS, steps: MOST = STEPS, packets, version: VERSION = 240, setupVersion: SETUP_VERSION = VERSION, ids = { own: ID_OF_UNIT, now: 952 }, sides = null, programs = null, chars = CHARS, fresh = {}, demo = null, plain = false, nameless = false }) {
  const setName = (d, t) => rename(d, t, chars);
  const VALUES = PRESET.length, SETTINGS = SETUP.length, STEP = 4 * VALUES, SIZE = AT.values + MOST * STEP, SETUP_SIZE = 4 * SETTINGS, PACKETS = packets ?? Math.ceil(VALUES / PER), SETUP_PACKETS = Math.ceil(SETTINGS / PER);
  const roles = (rows) => new Map(rows.map(([id, , , , , role], i) => [role ?? id, i])), places = roles(PRESET), setupPlaces = roles(SETUP); if (places.has(831)) { places.set(954, places.get(954) ?? places.get(831)); places.delete(831); }
  /** The place of a role in a step or in the setup; undefined when the unit does not have it. */
  const at = (role) => places.get(role), atSetup = (role) => setupPlaces.get(role);
  const stepAt = (s) => AT.values + s * STEP, valAt = (d, s, i) => get4(d, stepAt(s) + 4 * i), putAt = (d, s, i, v) => put4(d, stepAt(s) + 4 * i, v);
  /** A value of the step that is shown, by its place; get and put take a role. */
  const val = (d, i) => valAt(d, shownOf(d), i), setVal = (d, i, v) => putAt(d, shownOf(d), i, v), get = (d, role) => val(d, at(role)), put = (d, role, v) => setVal(d, at(role), v);
  const setupVal = (d, i) => get4(d, 4 * i), setSetup = (d, i, v) => put4(d, 4 * i, v), own = atSetup(ids.own), idOfSetup = (d) => (own === undefined ? 0 : setupVal(d, own) % ANY);
  /** The number of the preset in use, from one or two settings; read(place) gives a setting. The settings for a preset: [place, value][]. */
  const nowOf = (read) => !PLACES ? 0 : read(atSetup(ids.now)) + (sides ? sides.per * read(atSetup(sides.side)) : 0), nowParts = (n) => (!PLACES ? [] : sides ? [[atSetup(ids.now), (n - 1) % sides.per + 1], [atSetup(sides.side), Math.floor((n - 1) / sides.per)]] : [[atSetup(ids.now), n]]);
  const lists = new Map();
  function textsOf(row) {
    const [, lo, hi, , t] = row; if (typeof t === 'string' && t !== '#freq' && t !== '#hz') return null; const key = `${t}:${lo}:${hi}`; if (lists.has(key)) return lists.get(key);
    const l = typeof t === 'string' ? range(hi - lo + 1).map((i) => (t === '#hz' ? `${Math.round(20 * 2 ** ((lo + i) / 24))} Hz` : hertz(lo + i))) : unpack(TEXTS[t]); lists.set(key, l); return l;
  }
  const textFor = (row, v) => textsOf(row)?.[v - row[1]] ?? NUMBERS[String(row[4]).slice(1)]?.(v) ?? String(v);

  // ---------------------------------------------------------------- memory
  /** Everything in range, as the unit keeps it. Steps that are not in the preset are empty. */
  function clean(data) {
    const d = new Uint8Array(SIZE); d.set(Uint8Array.from(data).subarray(0, SIZE)); setName(d, String.fromCharCode(...d.subarray(0, NAME)).split('\0')[0]); d[AT.tags] &= 15; d[AT.count] = Math.min(MOST, countOf(d)); d[AT.shown] = shownOf(d);
    range(d[AT.count]).forEach((s) => PRESET.forEach(([, lo, hi], i) => { const v = valAt(d, s, i); if (v < lo || v > hi) putAt(d, s, i, clampTo(v, lo, hi)); })); d.fill(0, stepAt(d[AT.count])); return d;
  }
  function initPreset(name = 'Init') { const d = new Uint8Array(SIZE); setName(d, name); d[AT.count] = 1; PRESET.forEach(([id, , , v], i) => putAt(d, 0, i, fresh[id] ?? v)); return d; }
  function initSetup() { const d = new Uint8Array(SETUP_SIZE); SETUP.forEach(([, , , v], i) => setSetup(d, i, v)); return d; }
  const cleanSetup = (data) => { const d = Uint8Array.from(data); SETUP.forEach(([, lo, hi], i) => setSetup(d, i, clampTo(setupVal(d, i), lo, hi))); return d; };
  /** One step as a preset of its own, as the edit buffer has it. */
  function oneStep(d, s = shownOf(d)) { const o = new Uint8Array(SIZE); o.set(d.subarray(0, AT.values)); o[AT.count] = 1; o[AT.shown] = 0; o.set(d.subarray(stepAt(s), stepAt(s + 1)), AT.values); return o; }
  /** The edit buffer put into the steps of its preset: into the step that is most like it. The unit does not tell which step is in use. The name and the
   *  tags stay those of the preset: a message for the edit buffer does not change them in the unit. */
  function mergeStep(preset, buffer) {
    if (!preset) return buffer; const d = Uint8Array.from(preset), far = range(countOf(d)).map((s) => range(VALUES).filter((i) => valAt(d, s, i) !== valAt(buffer, 0, i)).length), s = far.indexOf(Math.min(...far));
    d[AT.shown] = s; d.set(buffer.subarray(AT.values, AT.values + STEP), stepAt(s)); return d;
  }
  /** A new number of steps; a new step begins as the last one. */
  function setCount(d, n) { const was = countOf(d), now = clampTo(n, 1, MOST); for (let s = was; s < now; s++) d.copyWithin(stepAt(s), stepAt(was - 1), stepAt(was)); d.fill(0, stepAt(now)); d[AT.count] = now; d[AT.shown] = Math.min(d[AT.shown], now - 1); }

  // ---------------------------------------------------------------- messages
  const two = (n) => [n >> 7 & 127, n & 127], four = (v) => [v >> 21 & 127, v >> 14 & 127, v >> 7 & 127, v & 127], un2 = (b, o) => b[o] << 7 | b[o + 1], un4 = (b, o) => (b[o] << 25 | b[o + 1] << 18 | b[o + 2] << 11 | b[o + 3] << 4) >> 4;
  const sum = (l) => l.reduce((a, v) => (a + v) & 127, 0);
  const msg = (id, ...body) => Uint8Array.from([0xf0, 0, 1, 0x38, id & 127, MODEL, ...body, 0xf7]);
  const ask = { preset: (id, n) => msg(id, 0x45, ...two(n)), head: (id, n) => msg(id, plain ? 0x45 : 0x46, ...two(n)), setup: (id) => msg(id, 0x15, 0), value: (id, n) => msg(id, 0x47, ...two(n)) };
  const valueMessage = (id, n, v) => msg(id, 0x22, ...two(n), ...four(v)), doneMessage = (id, code, n = 0) => msg(id, 0x34, code, ...two(n));
  const headMessage = (id, n, d) => msg(id, 0x20, ...two(n), ...two(VERSION), ...d.subarray(0, NAME), ...four(tagsOf(d)), countOf(d));
  /** A whole preset: its header, then its messages for each step. Number 0 is the edit buffer; it takes one step, the one that is shown. */
  function presetMessages(id, n, d0) {
    const d = n ? d0 : oneStep(d0), out = [headMessage(id, n, d)];
    range(countOf(d) * PACKETS).forEach((k) => { const s = Math.floor(k / PACKETS), body = range(PER).flatMap((q) => { const i = PER * (k % PACKETS) + q; return four(i < VALUES ? valAt(d, s, i) : 0); }); out.push(msg(id, 0x21, k, ...body, sum(body))); }); return out;
  }
  /** The shown step into the edit buffer, all of it. A small pedal stores what comes for place 0 in the preset in use, so it gets each value by itself. */
  const editMessages = (id, d) => { if (plain) return PRESET.map(([n], i) => valueMessage(id, n, val(d, i))); const l = [...presetMessages(id, 0, d), ...ALONE.map((role) => valueMessage(id, PRESET[at(role)][0], get(d, role)))]; return sides ? [msg(id, MODE, 1), ...l, valueMessage(id, PRESET[at(sides.alone)][0], get(d, sides.alone)), msg(id, MODE, 0)] : l; };
  const setupMessages = (id, d) => range(SETUP_PACKETS).map((k) => { const body = range(PER).flatMap((q) => { const i = PER * k + q; return four(i < SETTINGS ? setupVal(d, i) : 0); }); return msg(id, 0x13, ...two(SETUP_VERSION), k, ...body, sum(body)); });
  const isOurs = (b) => b?.[0] === 0xf0 && b[1] === 0 && b[2] === 1 && b[3] === 0x38 && b[5] === MODEL && b.at(-1) === 0xf7;
  /** A unit with sides A and B takes a whole edit buffer only while its editor mode is on: 53 with 1 or 0. Without it number 0 is refused in silence. */
  const MODE = 0x53;
  const ASKS = { 0x45: 'preset', 0x15: 'setup', ...(plain ? {} : { 0x46: 'head', 0x47: 'value' }) };
  /** One message. A preset and the setup are several: join() puts them together. */
  function parse(b0) {
    const b = b0 && Uint8Array.from(b0); if (!isOurs(b) || b.subarray(1, -1).some((v) => v > 127)) return null; const id = b[4], op = b[6], n = b.length, broken = { what: 'broken', id, op };
    if (ASKS[op]) return n >= 9 ? { what: 'ask', of: ASKS[op], id, n: op === 0x15 ? 0 : un2(b, 7) } : broken;
    if (op === 0x20) return n === 32 ? { what: 'head', id, n: un2(b, 7), version: un2(b, 9), name: b.slice(11, 26), tags: un4(b, 26), count: b[30] } : broken;
    if (op === 0x21) return n === 110 && sum(b.subarray(8, 108)) === b[108] ? { what: 'part', id, k: b[7], values: range(PER).map((i) => un4(b, 8 + 4 * i)) } : broken;
    if (op === 0x13) return n === 112 && sum(b.subarray(10, 110)) === b[110] ? { what: 'setupPart', id, version: un2(b, 7), k: b[9], values: range(PER).map((i) => un4(b, 10 + 4 * i)) } : broken;
    if (op === 0x22) return n === 14 ? { what: 'value', id, n: un2(b, 7), v: un4(b, 9) } : broken;
    if (sides && op === MODE && n === 9 && b[7] < 2) return { what: 'mode', id, on: b[7] === 1 };
    if (op === 0x34) return { what: 'done', id, code: b[7], n: n > 10 ? un2(b, 8) : 0, ok: b[7] === 1 }; return { what: 'other', id, op };
  }
  /** Takes messages one by one and gives a whole preset {what, n, data} or setup when its last part comes. */
  function joiner() {
    let head = null, d = null, next = 0, set = null, at = 0;
    return (m) => {
      if (m?.what === 'head') { head = m.count >= 1 && m.count <= MOST && m.version === VERSION ? m : null; next = 0; if (head) { d = new Uint8Array(SIZE); d.set(m.name); setTags(d, m.tags); d[AT.count] = m.count; } return null; }
      if (m?.what === 'part') { if (!head || m.k !== next) { head = null; return null; } const s = Math.floor(next / PACKETS), from = PER * (next % PACKETS); m.values.forEach((v, q) => { if (from + q < VALUES) putAt(d, s, from + q, v); }); next++; if (next < head.count * PACKETS) return null; const r = { what: 'preset', id: head.id, n: head.n, data: clean(d) }; head = null; return r; }
      if (m?.what === 'setupPart') { if (m.version !== SETUP_VERSION) { set = null; return null; } if (!m.k) { set = new Uint8Array(SETUP_SIZE); at = 0; } if (!set || m.k !== at) { set = null; return null; } m.values.forEach((v, q) => { if (PER * at + q < SETTINGS) setSetup(set, PER * at + q, v); }); at++; if (at < SETUP_PACKETS) return null; const r = { what: 'setup', id: m.id, n: 0, data: set }; set = null; return r; } return null;
    };
  }
  /** The whole presets and setups in a list of messages, each with the messages it was made of. */
  function join(msgs) { const j = joiner(), out = []; let from = []; for (const raw of msgs) { const m = parse(raw); if (m?.what === 'head' || (m?.what === 'setupPart' && !m.k)) from = []; from.push(Uint8Array.from(raw)); const r = j(m); if (r) { out.push({ ...r, msgs: from }); from = []; } } return out; }

  // ---------------------------------------------------------------- the simulator
  /** Presets of our own for the demo: one effect after the other, some with two or three steps. */
  const DEMO = [['Two up', { 893: 1, 77: 3 }], ['Low choir', { 893: 1, 897: 1, 77: 4 }], ['Slap', { 891: 1, 274: 11 }], ['Long hall', { 892: 1, 289: 3 }], ['Doubled', { 894: 1, 160: 2 }], ['Tuned', { 895: 1, 898: 1, 827: 90 }], ['Phone line', { 895: 1, 896: 1, 801: 4 }], ['Slow chorus', { 890: 1, 236: 5 }], ['Chop', { 895: 1, 957: 1, 975: 0 }], ['Bright hall', { 892: 1, 289: 16 }]];
  function demoPreset(n) { const list = demo?.presets ?? DEMO, [name, set] = list[n % list.length], d = initPreset(n < list.length ? name : `${name} ${1 + Math.floor(n / list.length)}`), all = (l) => Object.entries(l).forEach(([r, v]) => put(d, places.has(r) ? r : +r, v)); setTags(d, demo ? 2 << (n % 16) : 1 << (n % 24)); all(set); if (MOST > 1 && n % 5 === 3) { setCount(d, 2 + n % 2); d[AT.shown] = 1; all({ 893: 1, 891: 1 }); d[AT.shown] = 0; } return d; }
  function simulate() {
    const st = { id: 0, /* the SysEx ID */ presets: range(PLACES).map((n) => (n < HELD ? demoPreset(n) : null)), setup: initSetup(), now: 1, step: 0, sent: [] }; const sync = () => { st.edit = oneStep(st.presets[st.now - 1] || initPreset(), 0); if (ALONE.length) put(st.edit, 895, 1); st.step = 0; nowParts(st.now).forEach(([i, v]) => setSetup(st.setup, i, v)); }; sync(); let j = joiner(), bad = null, bank = 0;
    const done = (code, n) => [doneMessage(st.id, code, n)], numbers = new Map(PRESET.map(([s], i) => [s, i])), setNumbers = new Map(SETUP.map(([s], i) => [s, i]));
    const load = (n) => { if (!st.presets[n - 1]) return; st.now = n; sync(); };
    return {
      state: st, load,
      handle(b) {
        const s = b[0] & 0xf0; if (plain && (s === 0xb0 || (s === 0xc0 && programs === null))) return []; if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0, 1, 0x38, MODEL, 0, 0xf7])];
        if (s === 0xb0 && b[1] === 32) { bank = b[2]; return []; } if (s === 0xc0) { load(programs === null ? bank * 128 + b[1] + 1 : b[1] - programs + 1); return []; }
        const m = b[0] === 0xf0 ? parse(b) : null; if (!m || (m.id !== st.id && (plain || m.id !== ANY) && (own === undefined || setupVal(st.setup, own) !== ANY))) return [];
        if (m.what === 'ask') {
          if (m.of === 'setup') return setupMessages(st.id, st.setup); if (m.of === 'value') { const i = numbers.get(m.n), q = setNumbers.get(m.n); return i !== undefined ? [valueMessage(st.id, m.n, val(st.edit, i))] : q !== undefined ? [valueMessage(st.id, m.n, setupVal(st.setup, q))] : []; }
          const d = !PLACES ? null : m.n ? st.presets[m.n - 1] : st.edit; return !d ? done(2, m.n) : m.of === 'head' ? [headMessage(st.id, m.n, d)] : presetMessages(st.id, m.n, d);
        }
        if (m.what === 'value') { const i = numbers.get(m.n), q = setNumbers.get(m.n); if (i !== undefined) setVal(st.edit, i, clampTo(m.v, PRESET[i][1], PRESET[i][2])); else if (q !== undefined) { setSetup(st.setup, q, m.v); st.setup = cleanSetup(st.setup); if ((sides || plain) && nowParts(1).some(([k]) => k === q)) load(nowOf((k) => setupVal(st.setup, k))); } return []; }
        if (m.what === 'mode') { st.mode = m.on; return []; }
        if (m.what === 'broken') { bad = 5; return m.op === 0x21 || m.op === 0x13 ? done(5) : []; } if (m.what === 'head') { bad = m.n > PLACES || !PLACES ? 2 : (m.n === 0 && m.count !== 1) || m.count < 1 || m.count > MOST ? 6 : null; if (bad) { j = joiner(); return done(bad, m.n); } }
        const r = j(m); if (!r) return []; if (r.what === 'setup') { st.setup = cleanSetup(r.data); const out = done(1); st.id = idOfSetup(st.setup); return out; }
        if (r.n) { st.presets[r.n - 1] = r.data; if (r.n === st.now) sync(); } else if (plain) { st.presets[st.now - 1] = r.data; sync(); } else if (!sides || st.mode) { const play = get(st.edit, 105); st.edit.set(r.data.subarray(AT.values), AT.values); if (ALONE.length) { put(st.edit, 105, play); put(st.edit, 895, 1); } } return done(1, r.n);
      },
    };
  }
  return { UNIT, MODEL, plain, nameless, chars, setName, PRESETS: PLACES, STEPS: MOST, IDS: ids, sides, PROGRAMS: programs, nowOf, nowParts, PRESET, SETUP, VALUES, SETTINGS, STEP, SIZE, SETUP_SIZE, PACKETS, SETUP_PACKETS, places, setupPlaces, at, atSetup, stepAt, valAt, putAt, val, setVal, get, put, setupVal, setSetup, textsOf, textFor, clean, initPreset, initSetup, cleanSetup, oneStep, mergeStep, setCount, msg, ask, valueMessage, doneMessage, headMessage, presetMessages, editMessages, setupMessages, isOurs, parse, joiner, join, demoPreset, simulate };
}
export const IDENTITY = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7];
