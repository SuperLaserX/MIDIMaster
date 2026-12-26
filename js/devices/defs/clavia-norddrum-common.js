// What the Nord Drum 2 and 3P share: a program (kit) of six channels as plain bits with a CRC behind them, the messages
// that ask for a stored one and store one, and the controllers with the channel in focus. Bits, message bytes and how
// they were found: docs/devices/clavia-norddrum2.md and clavia-norddrum3p.md. No OS could be read (both are scrambled), so
// the controller scaling is assumed.
import { getBits, setBits } from './clavia-nord-dump.js';
import * as S from './clavia-nord-sysex.js';

export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const CHANNELS = 6, NOTES = [60, 62, 64, 65, 67, 69];
const FOCUS = 70, ANY = 0x7f;
const ASK = 7, STORED = 8, ANSWER = 9, KEPT = 0x40; // the message numbers; 40 goes with every bank
export const ANSWERS = ['Stored', 'File does not exist', 'Memory is protected', 'Checksum error', 'Write error', 'Read error'];

function crc16(d) { let c = 0xffff; for (const b of d) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; } return c; }
const withCrc = (d) => { const c = crc16(d); return [...d, c & 255, c >> 8]; };

/** "id:bits,max,start,controller[/controller of the low part]" ..., "-:n" bits without a known use. */
function fieldsOf(text, at, o, suffix = '') {
  for (const t of text.trim().split(/\s+/)) {
    const [id, rest] = t.split(':'), [bits, max, def, cc] = rest.split(','), [hi, lo] = (cc ?? '').split('/');
    if (id !== '-') o[id + suffix] = { id, at, bits: Number(bits), max: Number(max), def: Number(def), cc: hi ? Number(hi) : null, low: lo ? Number(lo) : null };
    at += Number(bits);
  }
  return at;
}

// ---- controller values: `steps` values share the 128 (or 16384) equally, as the makers' other instruments do. Of the
// numbers that mean a value, the one in the middle goes, so rounding on the unit does not move it.
const inside = (v, steps, whole) => { const a = Math.ceil((v * whole) / steps), b = Math.ceil(((v + 1) * whole) / steps) - 1; return Math.floor((a + b) / 2); };

/**
 * @param {{format: number, version: number, banks: number, places: number, head: string, channel: string, letters?: boolean, pad?: boolean}} o
 *   head / channel: the bits before the channels and of one channel; pad: the last bits go out as a group of seven too;
 *   base: [byte, value] start values without a field; from / top: {id: the first / last value the controller reaches}.
 */
export function drum(o) {
  const FIELDS = {};
  let at = fieldsOf(o.head, 0, FIELDS);
  for (let c = 0; c < CHANNELS; c++) at = fieldsOf(o.channel, at, FIELDS, c + 1);
  if (at % 8) throw new Error(`layout ${at}`);
  const SIZE = at / 8, bits = (SIZE + 2) * 8, GROUPS = [Math.floor(bits / 7), Math.ceil(bits / 7)];
  const read = (d, id) => getBits(d, FIELDS[id]);
  const write = (d, id, v) => { const f = FIELDS[id]; setBits(d, f, Math.max(0, Math.min(f.max, Math.round(v)))); };
  const init = () => { const d = new Uint8Array(SIZE); for (const [i, x] of o.base ?? []) d[i] = x; for (const f of Object.values(FIELDS)) setBits(d, f, f.def); return d; };

  // ---- messages
  const ours = (m) => m?.[0] === 0xf0 && m[1] === 0x33 && m[4] === S.SERVICE && m[m.length - 1] === 0xf7;
  /** The body at the end of a message, or null: what the panel sends may have another head, so only the end counts. */
  function decode(m) {
    if (!ours(m) || m.length < 9 + GROUPS[0] || m.length > 60 + GROUPS[1] || !S.crcOk(m)) return null;
    for (const n of new Set(GROUPS)) {
      const d = S.fromSeven(Array.from(m).slice(-2 - n, -2), SIZE + 2), c = crc16(d.slice(0, SIZE));
      if (d[SIZE] === (c & 255) && d[SIZE + 1] === c >> 8) return d.slice(0, SIZE);
    }
    return null;
  }
  const isProgram = (m) => decode(m) !== null;
  const isStored = (m) => ours(m) && m[6] === STORED && isProgram(m);
  const numberOf = (m) => (m[7] & 63) * o.places + m[8];
  const seven = (d) => S.toSeven(o.pad ? [...d, 0] : d).slice(0, GROUPS[o.pad ? 1 : 0]);
  const message = (kind, data) => S.message(ANY, ANY, S.SERVICE, kind, data, o.version);
  const spot = (n) => [Math.floor(n / o.places) | KEPT, n % o.places];
  const encodeStored = (n, d) => message(STORED, [...spot(n), o.format, ...seven(withCrc(d))]);
  const ask = (n) => message(ASK, spot(n));
  const isAsk = (m) => ours(m) && m[6] === ASK && m.length === 11;
  const isAnswer = (m) => ours(m) && m[6] === ANSWER && S.crcOk(m);
  const answer = (n, code) => message(ANSWER, [...spot(n), code]);
  const placeOf = (n) => `${o.letters ? 'ABCDEFGH'[Math.floor(n / o.places)] : Math.floor(n / o.places) + 1}.${String((n % o.places) + 1).padStart(2, '0')}`;
  /** The bank's low part goes before the high one: the manual asks for that. */
  const select = (ch, n) => [[0xb0 | ch, 32, Math.floor(n / o.places)], [0xb0 | ch, 0, 0], [0xc0 | ch, n % o.places]];

  // ---- controllers
  const lows = new Map(), byCc = new Map();
  for (const f of Object.values(FIELDS)) if (f.cc != null) { byCc.set(f.cc, f.id); if (f.low != null) lows.set(f.low, f.id); }
  const own = (id, c) => (FIELDS[id] ? id : id + (c + 1));
  const span = (f) => { const lo = o.from?.[f.id] ?? 0; return { lo, steps: (o.top?.[f.id] ?? f.max) - lo + 1 }; };
  const focusOn = (ch, c) => [0xb0 | ch, FOCUS, inside(c, CHANNELS, 128)];
  /** The messages that set one field; c: the channel it is of, or null for one of the whole kit. */
  function controls(ch, f, c, v) {
    if (f.cc == null) return [];
    const { lo, steps } = span(f), x = inside(Math.max(0, Math.min(steps - 1, v - lo)), steps, f.low == null ? 128 : 16384);
    return [...(c == null ? [] : [focusOn(ch, c)]), ...(f.low == null ? [[0xb0 | ch, f.cc, x]] : [[0xb0 | ch, f.low, x & 127], [0xb0 | ch, f.cc, x >> 7]])];
  }
  /** Puts a controller into the program; st: {focus, low} is kept between messages. False when no value changed. */
  function applyController(d, st, cc, x) {
    if (cc === FOCUS) { st.focus = Math.min(CHANNELS - 1, Math.floor((x * CHANNELS) / 128)); return false; }
    if (lows.has(cc)) { st.low = { ...st.low, [lows.get(cc)]: x }; return false; }
    if (!byCc.has(cc)) return false;
    const id = byCc.get(cc), f = FIELDS[own(id, st.focus ?? 0)], { lo, steps } = span(f);
    setBits(d, f, lo + (f.low == null ? Math.floor((x * steps) / 128) : Math.floor(((x * 128 + (st.low?.[id] ?? 0)) * steps) / 16384)));
    return true;
  }
  /** Every value that has a controller. */
  const everything = (ch, d) => [
    ...Object.entries(FIELDS).filter(([k, f]) => k === f.id).flatMap(([k, f]) => controls(ch, f, null, read(d, k))),
    ...range(CHANNELS).flatMap((c) => [focusOn(ch, c), ...Object.entries(FIELDS).filter(([k, f]) => k === f.id + (c + 1)).flatMap(([k, f]) => controls(ch, f, null, read(d, k)))]),
  ];
  return { ...o, FIELDS, SIZE, COUNT: o.banks * o.places, read, write, init, ours, decode, isProgram, isStored, numberOf, encodeStored, ask, isAsk, isAnswer, answer, placeOf, select, controls, applyController, everything, focusOn };
}

const chan = (ctx) => (ctx?.channel ?? 0) & 15;
/** One program or kit as an editor object. t: the texts and pages of the model. */
export function drumObject(D, t) {
  const st = { focus: 0, at: 0 }; // the unit's channel in focus and the place last chosen, as far as MIDI told
  const word = t.word, small = word.toLowerCase();
  const isPlace = (n) => (m) => D.isStored(m) && D.numberOf(m) === n;
  const fetch = (api, n) => api.request(D.ask(n), isPlace(n), D.decode);
  const place = (b, i) => b * D.places + i;
  return {
    key: 'program', page: word, icon: '◉', label: word, size: D.SIZE, init: D.init, params: t.params, sections: t.sections, maxTabs: t.sections.length, layout: t.layout, groupInfo: t.groupInfo, cols: 3,
    note: `Read loads the ${small} last selected here: changes on the unit that are not stored are lost. Changes made here are heard at once${t.notLive ? `, except ${t.notLive}` : ''}.`,
    fetch: async (api) => { api.send(D.select(chan(api.ctx), st.at)); return fetch(api, st.at); },
    match: D.isProgram, decode: D.decode,
    sendParam: (p, _v, d, ctx) => { if (p.part != null) st.focus = p.part; return D.controls(chan(ctx), D.FIELDS[p.key], p.part ?? null, D.read(d, p.key)); },
    sendAll: { label: 'Send to the unit', title: `Send every value that has a controller (heard at once, not stored)${t.notLive ? `; not ${t.notLive}` : ''}`, build: (d, ctx) => D.everything(chan(ctx), d) },
    receive: (raw, data, ctx) => {
      if (raw[0] === 0xf0) return D.isStored(raw) ? null : D.decode(raw); // sent from the panel: what is played now
      if (raw[0] === (0xc0 | chan(ctx))) { st.at = Math.min(D.banks - 1, st.bank ?? Math.floor(st.at / D.places)) * D.places + Math.min(D.places - 1, raw[1]); return null; }
      if (raw[0] !== (0xb0 | chan(ctx))) return null;
      if (raw[1] === 32) { st.bank = raw[2]; return null; }
      const d = Uint8Array.from(data);
      return D.applyController(d, st, raw[1], raw[2]) ? d : null;
    },
    toSyx: (d) => D.encodeStored(st.at, d),
    fromSyx: (msgs) => { const m = msgs.find(D.isProgram); return m ? D.decode(m) : null; },
    actions: [{ label: 'Init', title: 'Start from neutral values (not sent until you change something or press Send)', run: (api) => api.setData(D.init()) }],
    multi: { tab: 'mixer', label: 'Channels', count: CHANNELS, section: (c) => `ch${c}`, partLabel: (c) => `CH ${c + 1}`, columns: t.columns, note: t.multiNote },
    slots: {
      label: `${word}s`, banks: range(D.banks).map((b) => [b, t.bank(b)]), count: () => D.places, slotLabel: (b, i) => D.placeOf(place(b, i)), needs: 'reply', scannable: () => false,
      fetch: async (api, b, i) => { const d = await fetch(api, place(b, i)); st.at = place(b, i); return d; },
      recall: (b, i, ctx) => { st.at = place(b, i); st.bank = b; return D.select(chan(ctx), st.at); },
      store: (b, i, _ctx, d) => D.encodeStored(place(b, i), d),
      stored: async (api, b, i, d) => { await new Promise((r) => { setTimeout(r, 300); }); const back = await fetch(api, place(b, i)); return back.every((x, k) => x === d[k]); },
      note: `Storing needs Memory Protect Off on the unit. The ${small}s have no names.`,
    },
    generator: true, category: () => 'drums', toCommon: t.toCommon, fromCommon: t.fromCommon,
  };
}

/** The definition around the object. */
export function drumDef(D, program, t) {
  const word = t.word, small = word.toLowerCase(), menu = 'SHIFT + MIDI';
  return {
    sysex: { manufacturer: [0x33], model: [ANY], deviceIdDefault: ANY },
    deviceId: false, identity: false,
    minGap: 2,
    gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 100 : D.isStored(b) ? 200 : 0),
    unitSetup: [
      { name: 'Global MIDI channel', value: 'the channel on this page', where: `${menu}, item GL (channel 10 from the factory)`, need: 'live edits and Play.' },
      { name: 'Control Change and Program Change', value: 'Send and Receive (Sr)', where: `${menu}, items CC and PC`, need: 'live edits and Play.' },
      { name: 'Memory Protect', value: 'Off (Pr.Of)', where: 'SHIFT + SYSTEM; the {turn} dial changes it', need: 'storing.' },
    ],
    recognise: (raw) => D.isProgram(raw), isOwn: (raw) => D.isProgram(raw) || D.isAnswer(raw), isRequest: D.isAsk,
    describe: (raw) => {
      if (D.isProgram(raw)) return `${t.model} ${small} ${D.isStored(raw) ? D.placeOf(D.numberOf(raw)) : '(being played)'}`;
      if (D.isAnswer(raw)) return `${t.model}: ${ANSWERS[raw[9]] ?? 'unknown answer'}`;
      return D.isAsk(raw) ? `${t.model} request` : null;
    },
    libraryItems: (msgs) => msgs.flatMap((m, i) => {
      const data = D.decode(m);
      if (!data) return [];
      const label = D.isStored(m) ? `${word} ${D.placeOf(D.numberOf(m))}` : word;
      return [{ key: String(i), label, name: label, object: 'program', data, msgs: [m] }];
    }),
    skipOnSend: (raw) => (D.isAsk(raw) ? 'requests' : D.isAnswer(raw) ? 'answers' : null),
    // the unit tells how each store went
    refusal: (raw) => (D.isAnswer(raw) && raw[9] ? ANSWERS[raw[9]] ?? `error ${raw[9]}` : null),
    awaitOnSend: (b) => (D.isStored(b) ? { timeout: 5000, answer: D.isAnswer, ok: (m) => m[9] === 0 } : null),
    sendQuestion: (msgs) => {
      const n = msgs.filter(D.isStored).length;
      return n ? { title: 'Store', ok: 'Send', text: `This replaces ${n} ${small}${n === 1 ? '' : 's'} in the unit's memory.`, more: 'Save the unit\'s own first: Complete dump. Memory Protect must be Off on the unit.' } : null;
    },
    fullDump: range(D.COUNT).map((n) => ({
      label: `${word} ${D.placeOf(n)}`, entry: `${word}s, ${t.bank(Math.floor(n / D.places))}`, expect: 1, timeout: 5000, seconds: 0.2,
      bytes: () => D.ask(n), accept: (m) => D.isStored(m) && D.numberOf(m) === n,
    })),
    objects: [program],
  };
}

/** A unit for demo mode and the tests: it follows the rules above, which no OS has confirmed. */
export const drumSimulator = (D, demo) => () => {
  const kept = new Map(), program = (n) => kept.get(n) ?? demo(n);
  const st = { edit: program(0).slice(), focus: 0, bank: 0, selected: 0, protect: false, kept };
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xb0 || kind === 0xc0) {
        if (kind === 0xc0) { if (st.bank < D.banks && b[1] < D.places) { st.selected = st.bank * D.places + b[1]; st.edit = program(st.selected).slice(); } } else if (b[1] === 32) st.bank = b[2]; else D.applyController(st.edit, st, b[1], b[2]);
        return [];
      }
      if (D.isAsk(b)) { const n = D.numberOf(b); return n < D.COUNT ? [D.encodeStored(n, program(n))] : [D.answer(n, 1)]; }
      if (!D.ours(b)) return null;
      if (D.isStored(b)) { if (st.protect) return [D.answer(D.numberOf(b), 2)]; kept.set(D.numberOf(b), D.decode(b)); return [D.answer(D.numberOf(b), 0)]; }
      return [];
    },
  };
};
