// Black Corporation Kijimi and Xerxes: what the two share. Both run the same OS core: the same messages, a program of 256 seven-bit
// bytes, 128 microtunings. The controls are in black-corporation-kijimi.js and black-corporation-xerxes.js; docs/devices/ of both.
//
//   F0 00 48 06 <02 Kijimi, 03 Xerxes> <command> ... F7
//   00 bank program 256 bytes   a program, stored; also the answer to 13 bank program
//   02 bank   selects a bank: the next program change plays from it. Works with "cc receive" off, as the program change does
//   14 -> 14 256 bytes   the sound playing (Kijimi only: the Xerxes does not answer)
//   15 -> 15 version   30 -> 30 on   microtuning;  31 on   switches it;  32 n -> tuning n;  33 n -> its name
//   11 <16 characters>   opens the page that saves the current tuning
// Commands 01 and 07 take an OS: nothing here builds or sends them.

import { TUNING_SIZE, TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName, setKeyPitch, tuningToCommon, tuningFromCommon } from './oberheim-ob6-tuning.js';

export const PROGRAM = 256, COUNT = 128, TUNINGS = 128;
const COMMANDS = { 0x00: [2 + PROGRAM], 0x02: [1], 0x11: [16], 0x13: [2], 0x14: [0, PROGRAM], 0x15: [0, 3], 0x30: [0, 1], 0x31: [1], 0x32: [1], 0x33: [1, 17, 18] };
const text16 = (name) => Array.from(String(name).padEnd(16).slice(0, 16), (c) => { const x = c.charCodeAt(0); return x >= 32 && x < 127 ? x : 32; });
/** The messages of one of the two (id: 2 or 3). */
export function messages(id) {
  const message = (command, ...body) => [0xf0, 0x00, 0x48, 0x06, id, command, ...body, 0xf7];
  const parse = (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x00 || raw[2] !== 0x48 || raw[3] !== 0x06 || raw[4] !== id || raw[raw.length - 1] !== 0xf7) return null;
    const command = raw[5], data = raw.slice(6, raw.length - 1);
    return COMMANDS[command]?.includes(data.length) ? { command, data } : null;
  };
  return {
    message, parse,
    program: (bank, number, d) => message(0x00, bank, number, ...Array.from(d.subarray(0, PROGRAM), (x) => x & 0x7f)),
    programIn(raw) { const m = parse(raw); return m?.command === 0x00 && m.data[1] < COUNT ? { bank: m.data[0], number: m.data[1], data: Uint8Array.from(m.data.slice(2)) } : null; },
    bank: (n) => message(0x02, n), request: (bank, number) => message(0x13, bank, number), playing: () => message(0x14), hello: () => message(0x15),
    tuningState: () => message(0x30), tuningOn: (on) => message(0x31, on ? 1 : 0), tuningRequest: (n) => message(0x32, n), tuningName: (n) => message(0x33, n), tuningSave: (name) => message(0x11, ...text16(name)),
  };
}
/** A place nothing was stored in. */
export const isEmpty = (d) => d.every((x) => (x & 0x7f) === 0x7f);
export const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
export const cc = (channel, n, v) => [0xb0 | channel, n, v];
export const list = (names) => names.map((n, i) => [i, n]);
export const signed = (x, n, unit) => `${x > 0 ? '+' : ''}${x.toFixed(n)}${unit}`;
/** Cut off, not rounded, as both units write their numbers. */
export const cut = (x, n) => { const k = 10 ** n; return (Math.trunc(x * k + (x < 0 ? -1e-6 : 1e-6)) / k + 0).toFixed(n); };

export async function ask(g, bytes, take, timeout = 1200) {
  const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => !!take(raw), timeout });
  return take(Uint8Array.from(r.raw ?? r));
}
export const inTurn = async (g, msgs) => { for (const m of msgs) await g.client.send(Uint8Array.from(m)); };

/**
 * One of the two editors. s: { id, name, usb (its port name), family, M, banks: [[number, label, writable]], params, sections, layout, groups, init,
 *   live(p, v, d, ctx), all(d, ctx), place(d): the bytes as they are stored, taken(p): a program as the unit plays it, playing (it answers 14), follow(d, number, value, channel), channelOf(ctx),
 *   toCommon, fromCommon, exclude, note, simulate, coverage, unitSetup, answersBoth (over USB and at the MIDI socket) }
 */
export function definition(s) {
  const { M } = s;
  const bankLabel = new Map(s.banks.map(([n, l]) => [n, l])), writable = new Map(s.banks.map(([n, , w]) => [n, w]));
  const placeName = (b, i) => `${bankLabel.get(b) ?? `Bank ${b}`}, ${i + 1}`;

  async function readProgram(g, bank, number) {
    return ask(g, M.request(bank, number), (raw) => { const p = M.programIn(raw); return p && p.bank === bank && p.number === number ? p : null; }, 2000);
  }
  const store = (bank, number, d) => (writable.get(bank) ? [M.bank(bank), M.program(bank, number, s.place(d))] : []);
  const recall = (bank, number, ctx) => [M.bank(bank), [0xc0 | s.channelOf(ctx), number]];

  // ---------------------------------------------------------------- the panel's controllers move the controls shown
  const heard = { g: null, off: null };
  function follow(g) {
    if (heard.g === g) return;
    heard.off?.(); heard.g = g; heard.off = null;
    if (!g.transport?.on) return;
    let drawn = null;
    const off = g.transport.on('midi', (raw) => {
      const d = g.objectData?.program;
      if ((raw[0] & 0xf0) !== 0xb0 || !d || !s.follow(d, raw[1], raw[2], raw[0] & 15)) return;
      drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'program'); }, 80);
    });
    heard.off = () => { off?.(); clearTimeout(drawn); };
  }

  // ---------------------------------------------------------------- program
  const readPlaying = async (g) => s.taken({ data: Uint8Array.from(await ask(g, M.playing(), (raw) => { const m = M.parse(raw); return m?.command === 0x14 && m.data.length === PROGRAM ? m.data : null; }, 2000)), playing: true });
  const programObj = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM, init: s.init, params: s.params, sections: s.sections, layout: s.layout, groupInfo: s.groups, cols: 3,
    name: () => '', needs: 'cc', note: s.note,
    ...(s.playing ? { fetch: async ({ g }) => { if (g.can && !g.can('reply')) throw new Error('Reading needs the USB connection.'); return readPlaying(g); }, get fetchOnOpen() { return heard.g?.can?.('reply') !== false; } } : {}),
    sendParam: s.live,
    sendAll: { label: 'Send to the sound playing', title: 'Every knob and button; the program\'s settings go only with Store', needs: 'cc', memory: false, build: s.all },
    toSyx: (d) => M.program(s.banks[0][0], 0, s.place(d)),
    fromSyx: (msgs) => { for (const m of msgs) { const p = M.programIn(m); if (p && !isEmpty(p.data)) return s.taken(p); } return null; },
    actions: [{ label: 'Init', title: 'A plain sound, into the sound playing', needs: 'cc', run: (api) => { const d = s.init(); api.setData(d); api.send(s.all(d, api.ctx)); } }],
    slots: {
      label: 'Programs', banks: s.banks.map(([n, l]) => [n, l]), count: COUNT, slotLabel: (_b, i) => String(i + 1), writable: (b) => !!writable.get(b),
      scannable: () => false, needs: 'reply', recallNeeds: 'sysex', storeNeeds: 'sysex',
      note: (b) => (writable.get(b) ? 'The unit gives its programs no names.' : 'The unit\'s own programs, read only here.'),
      recall,
      play: ({ g, ctx }, b, i) => inTurn(g, recall(b, i, ctx)),
      fetch: async ({ g, ctx }, b, i) => { const p = await readProgram(g, b, i); if (isEmpty(p.data)) throw new Error(`${placeName(b, i)} is empty.`); await inTurn(g, recall(b, i, ctx)); return s.taken(p); },
      store: (b, i, _ctx, d) => store(b, i, Uint8Array.from(d)),
      stored: async ({ g }, b, i, d) => (writable.get(b) ? same((await readProgram(g, b, i)).data, s.place(Uint8Array.from(d))) : false),
    },
    generator: { exclude: s.exclude },
    toCommon: s.toCommon, fromCommon: s.fromCommon,
  };

  // ---------------------------------------------------------------- microtuning
  // The unit loads its saved tuning when microtuning goes on, so it is switched on before a tuning is sent: a tuning that arrives while it is off is lost.
  const KEYS = 120; // the unit leaves the last eight keys alone
  const frames = (d) => [M.tuningOn(1), tuningFrame(d)];
  const tuningOf = (raw) => { const { data } = decodeTuning(raw); if (data.subarray(17 + 3 * KEYS).every((x) => x === 0)) for (let k = KEYS; k < 128; k++) setKeyPitch(data, k, k << 14); return data; };
  const tuningText = (raw, n) => { const m = M.parse(raw); return m?.command === 0x33 && m.data.length > 1 && m.data[0] === n ? { name: String.fromCharCode(...Array.from(m.data.slice(1)).filter((c) => c >= 32 && c < 127)).trim() } : null; };
  const readName = async (g, n) => (await ask(g, M.tuningName(n), (raw) => tuningText(raw, n))).name;
  async function readTuning(g, n) {
    if (await readName(g, n) === 'empty') throw new Error(`Tuning ${n + 1} is empty.`);
    return ask(g, M.tuningRequest(n), (raw) => (isTuning(raw) ? tuningOf(raw) : null), 2000);
  }
  const KEY_PARAMS = TUNING_PARAMS.slice(1, 1 + KEYS).map((p) => ({ ...p, group: 'Keys' })); const KEY_SET = new Set(KEY_PARAMS.map((p) => p.key));
  const OB = 'oberheim-ob6';
  const tuningObj = {
    key: 'tuning', page: 'Microtuning', icon: '♯', label: 'Microtuning', size: TUNING_SIZE, init: () => { const d = tuningInit(); d[0] = 0; return d; }, needs: 'sysex', fetchOnOpen: false,
    params: KEY_PARAMS, cols: 4, name: tuningName,
    layout: TUNING_LAYOUT.filter((x) => x.group !== 'Slot').map((x) => ({ ...x, group: 'Keys', rows: x.rows.map((r) => ({ ...r, keys: r.keys.filter((k) => KEY_SET.has(k)) })).filter((r) => r.keys.length) })),
    nameField: { length: 16, help: 'The name goes with the tuning when it is saved', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
    note: 'Changes play at once and switch microtuning on. The tuning playing cannot be read, the saved ones can.',
    sendParam: (_p, _v, d) => frames(d),
    sendAll: { label: 'Send to the unit', title: 'Plays this tuning and switches microtuning on', needs: 'sysex', memory: false, build: frames },
    toSyx: tuningFrame, fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return tuningOf(m); return null; },
    actions: [
      ...TUNING_PRESETS.map(([label, title, make]) => ({ label, title, needs: 'sysex', run: ({ setData, data, send }) => { const d = make(data); setData(d); send(frames(d)); } })),
      { label: 'Switch off', title: 'The unit plays its normal tuning again', needs: 'sysex', run: ({ send }) => send(M.tuningOn(0)) },
      { label: 'Save on the unit...', title: 'Sends the tuning and opens the unit\'s save page: select the place there', needs: 'sysex', run: ({ data, send, toast }) => { send([...frames(data), M.tuningSave(tuningName(data))]); toast('Select the place on the unit and press ENTER.', '', 6000); } },
    ],
    slots: {
      label: 'Saved tunings', banks: [[0, 'Saved']], count: TUNINGS, slotLabel: (_b, i) => String(i + 1), needs: 'reply', writable: () => false,
      note: 'Filled with Save on the unit...',
      fetchName: async ({ g }, _b, i) => { const n = await readName(g, i); return n === 'empty' ? '(empty)' : n; },
      fetch: ({ g }, _b, i) => readTuning(g, i),
      play: async ({ g, send }, _b, i) => { send(frames(await readTuning(g, i))); },
    },
    patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
    toCommon: (d) => { const c = tuningToCommon(d); return { ...c, extra: { ...c.extra, family: s.family, model: s.family } }; },
    fromCommon: (c, base) => tuningFromCommon(c?.extra?.family === s.family && c.extra.tuning ? { ...c, extra: { ...c.extra, family: OB } } : c, base || tuningInit()),
  };

  // ---------------------------------------------------------------- files and dumps
  function libraryItems(msgs) {
    return msgs.flatMap((m, k) => {
      const p = M.programIn(m);
      if (p) {
        if (isEmpty(p.data)) return [];
        const label = placeName(p.bank, p.number), data = s.taken(p);
        return [{ key: `${p.bank}:${p.number}:${k}`, label, name: label, object: 'program', data, msgs: store(p.bank, p.number, data) }];
      }
      if (isTuning(m)) { const data = tuningOf(m); return [{ key: `t${k}`, label: 'Microtuning', name: tuningName(data), object: 'tuning', data, msgs: frames(data) }]; }
      return [];
    });
  }
  const saved = new Map(); // tuning -> it holds something
  const fullDump = [
    ...s.banks.flatMap(([b, label, own]) => Array.from({ length: COUNT }, (_, i) => ({
      entry: label, group: own ? 'Programs' : 'Factory programs', ...(own ? {} : { optional: true }), label: placeName(b, i), bytes: () => M.request(b, i), expect: 1, timeout: 1500, quiet: 200, seconds: 0.05, retry: 1,
      accept: (raw) => { const p = M.programIn(raw); return p?.bank === b && p.number === i; },
    }))),
    // the names first: a tuning asked for that is empty comes back as nonsense, so only the others are
    ...Array.from({ length: TUNINGS }, (_, i) => ({ entry: 'Tunings', group: 'Tunings', label: `Name of tuning ${i + 1}`, bytes: () => M.tuningName(i), expect: 1, timeout: 600, quiet: 100, seconds: 0.02, silentOk: true, accept: (raw) => { const t = tuningText(raw, i); if (t) saved.set(i, t.name !== 'empty'); return !!t; } })),
    ...Array.from({ length: TUNINGS }, (_, i) => ({ entry: 'Tunings', group: 'Tunings', label: `Tuning ${i + 1}`, bytes: () => (saved.get(i) ? M.tuningRequest(i) : M.tuningName(i)), expect: 1, timeout: 600, quiet: 100, seconds: 0.02, silentOk: true, accept: (raw) => (saved.get(i) ? isTuning(raw) : !!tuningText(raw, i)) })),
  ];

  // ---------------------------------------------------------------- messages and connection
  const REQUESTS = new Set([0x13, 0x32]);
  const TEXT = {
    0x00: (d) => `program ${placeName(d[0], d[1])}`, 0x02: (d) => `select ${bankLabel.get(d[0]) ?? `bank ${d[0]}`}`, 0x11: () => 'save the tuning', 0x13: (d) => `request program ${placeName(d[0], d[1])}`, 0x14: (d) => (d.length ? 'the sound playing' : 'request the sound playing'),
    0x15: (d) => (d.length ? `OS ${Array.from(d).join('.')}` : 'request version'), 0x30: (d) => (d.length ? `microtuning ${d[0] ? 'on' : 'off'}` : 'request microtuning state'), 0x31: (d) => `microtuning ${d[0] ? 'on' : 'off'}`, 0x32: (d) => `request tuning ${d[0] + 1}`, 0x33: (d) => `tuning name ${d[0] + 1}`,
  };
  const isOwn = (raw) => !!M.parse(raw);
  return {
    simulate: s.simulate,
    // a store is written to the unit's memory in 50 ms after it (205 ms on the Xerxes), a program change plays 100 ms after it;
    // at times the Xerxes loses what comes in shortly after a bank message (up to 40 ms seen)
    gapAfter: (b) => (M.programIn(b) ? 300 : M.parse(b)?.command === 0x02 ? 100 : (b[0] & 0xf0) === 0xc0 ? 150 : 0),
    coverage: s.coverage,
    sysex: { manufacturer: [0x00, 0x48, 0x06], deviceIdDefault: 0 },
    deviceId: false, identity: false,
    ports: { input: s.usb, output: s.usb },
    link: ({ input, output }) => {
      const all = ['sysex', 'cc', 'pc', 'notes'];
      if (s.usb.test(output)) return { key: 'usb', label: 'USB', can: s.usb.test(input) ? [...all, 'reply'] : all, gap: 2, note: s.usb.test(input) ? 'Everything works here.' : 'Select the unit\'s USB port for the input too: programs can be read then.' };
      return s.answersBoth ? { key: 'din', label: 'MIDI', can: [...all, 'reply'], gap: 2, note: 'Everything works here. Reading also needs a cable from the unit\'s MIDI OUT.' } : { key: 'din', label: 'MIDI', can: all, gap: 2, note: 'Live changes, Play and Store work. Reading needs USB: the unit answers only there.' };
    },
    linkNeeds: { reply: 'the USB connection' },
    unitSetup: s.unitSetup,
    status: (g) => { follow(g); return []; },
    describe: (raw) => { const m = M.parse(raw); return m ? `${s.name} ${TEXT[m.command]?.(m.data) ?? 'message'}` : null; },
    recognise: (raw) => !!M.programIn(raw) || isTuning(raw), isOwn,
    isRequest: (raw) => { const m = M.parse(raw); return !!m && (REQUESTS.has(m.command) || ([0x14, 0x15, 0x30].includes(m.command) && !m.data.length) || (m.command === 0x33 && m.data.length === 1)); },
    prefer: (msgs) => (msgs.some((m) => M.programIn(m)) ? 2 : 0.5),
    libraryItems, sendItems: true,
    objects: [programObj, tuningObj],
    requests: [{ label: 'Version', bytes: () => M.hello(), needs: 'reply' }, { label: `Program 1 of ${s.banks.find((b) => b[2])[1]}`, bytes: () => M.request(s.banks.find((b) => b[2])[0], 0), needs: 'reply' }],
    fullDump,
    _test: { follow, heard },
  };
}

/** The demo unit: { M, banks, demo(bank, number), version, controller(playing, status, number, value), playing } */
export function simulator(s) {
  return () => {
    const st = { slots: new Map(), bank: s.banks[0][0], number: 0, playing: s.demo(s.banks[0][0], 0), micro: 0, tuning: tuningInit(), tunings: Array(TUNINGS).fill(null), saving: null };
    const get = (b, n) => st.slots.get(`${b}:${n}`) || s.demo(b, n);
    st.tunings[0] = setTuningName(tuningInit(), 'Demo tuning');
    const { M } = s; const known = new Set(s.banks.map((b) => b[0]));
    function take(raw) {
      if ((raw[0] & 0xf0) === 0xb0) { if (raw[1] === 0) { const b = s.banks.find((x) => x[3] === raw[2]); if (b) { st.bank = b[0]; st.playing = Uint8Array.from(get(st.bank, st.number)); } } else s.controller(st.playing, raw[0] & 15, raw[1], raw[2]); return null; }
      if ((raw[0] & 0xf0) === 0xc0) { st.number = raw[1]; st.playing = Uint8Array.from(get(st.bank, raw[1])); return null; }
      if (raw[0] !== 0xf0) return null;
      if (isTuning(raw)) { if (st.micro) st.tuning = decodeTuning(raw).data; else { st.micro = 1; st.tuning = tuningInit(); } return null; } // off: the saved tuning is loaded over it
      const m = M.parse(raw);
      if (!m) return null;
      const [a, b] = m.data;
      switch (m.command) {
        case 0x00: { const p = M.programIn(raw); st.slots.set(`${s.storesInSelected ? st.bank : p.bank}:${p.number}`, p.data); return null; }
        case 0x02: if (known.has(a)) st.bank = a; return null;
        case 0x11: st.saving = String.fromCharCode(...m.data).trimEnd(); return null;
        case 0x13: return [M.program(a, b, get(a, b))];
        case 0x14: return s.playing ? [M.message(0x14, ...st.playing)] : null;
        case 0x15: return m.data.length ? null : [M.message(0x15, ...s.version)];
        case 0x30: return m.data.length ? null : [M.message(0x30, st.micro)];
        case 0x31: st.micro = a ? 1 : 0; return null;
        case 0x32: return st.tunings[a] ? [tuningFrame(st.tunings[a])] : null;
        case 0x33: return [M.message(0x33, a, ...(st.tunings[a] ? text16(tuningName(st.tunings[a])) : text16('empty').map((c) => (c === 32 ? 0 : c))))];
        default: return null;
      }
    }
    return { state: st, get, handle: (raw) => take(raw) ?? [] };
  };
}
