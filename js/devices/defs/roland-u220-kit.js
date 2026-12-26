// The editor of the Roland U-220 and U-20 (roland-u220.js, roland-u20.js). From their own operating systems, run in an emulator
// (tools/roland/la/u220.mjs, tests/roland-u220-emu.test.js); docs/devices/roland-u220.md.
//
// - What is being played: read in blocks, every setting changed by its own message.
// - The memory: any place is read or written alone. A write to the U-20's RAM card without a card, or a protected one, is lost
//   without a word, so a store is read back.
// - A patch holds only the numbers of its timbres and its rhythm set (a keyboard patch those of its chords). The block of a patch does
//   not load them; sending a number does, also one that did not change.
// - The U-20 loads a number from the memory its patch was chosen from, internal or RAM card (a program change on the control
//   channel or its panel choose; a block does not). It does not tell which over MIDI.
import * as U from './roland-u220-data.js';
import { makeTranslator } from './roland-u220-translate.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { readBlock, addrToInt } from '../../core/midi/roland.js';

const { PARTS, G } = U;
const devOf = (ctx) => (ctx?.deviceId ?? 16) & 31;
const messageMs = 0.15; // seconds a dump message of 128 half bytes takes

export function make(kind) {
  const u220 = kind === 'u220', NAME = u220 ? 'U-220' : 'U-20', L = U.layout(kind), O = L.objects, TR = makeTranslator(L);
  const MENU = u220 ? 'EDIT > Setup > MIDI' : 'EDIT > Setup > MIDI > Common';
  const SILENT = `The ${NAME} does not answer. Set Rx SysEx to On (${MENU}).`, NO_CARD = 'The RAM card does not answer. Is it in the U-20?';
  let timbre = 0, chord = 0; // the ones the Timbre and Chord pages edit
  const has = (ctx, key) => !!(ctx?.data?.[key] && ctx.loaded?.has(key)), stale = (ctx, key) => ctx?.loaded?.delete?.(key);
  const nOf = (key) => (key === 'patch' ? timbre : key === 'chord' ? chord : 0);
  const byKey = (key, k) => O[key].params.find((p) => p.key === k);

  // ---------------------------------------------------------------- reading
  const readBytes = async (api, addr, bytes, more) => U.unnib(await readBlock(api.g.client, U.MODEL, devOf(api.g.ctx), addr, 2 * bytes, { timeout: 1500, quiet: 700, ...more }));
  /** The setup; it also finds the unit's SysEx device ID. */
  async function readSetup(api) {
    const { g } = api, first = devOf(g.ctx);
    for (const dev of [first, ...Array.from({ length: 32 }, (_, i) => (i + 16) & 31).filter((d) => d !== first)]) {
      let d;
      try { d = U.unnib(await readBlock(g.client, U.MODEL, dev, [0, 0, 0], 2 * O.system.size, { timeout: dev === first ? 900 : 200, quiet: 300, retries: 0 })); } catch (err) { if (err?.cancelled) throw err; continue; }
      if (dev !== first) { g.deviceId = dev; api.toast?.(`The ${NAME} has SysEx Device ID ${dev + 1}: set here.`, 'good', 5000); }
      return O.system.clean(d);
    }
    throw new Error(SILENT);
  }
  async function readLive(api, key, n = nOf(key)) {
    if (!has(api.g.ctx, 'system')) api.g.setObjectData?.('system', await readSetup(api)); // the first read of a connection: its device ID
    let d;
    try { d = await readBytes(api, O[key].live[n], O[key].size); } catch (err) { if (err?.cancelled) throw err; throw new Error(/^Incomplete/.test(err.message) ? err.message : SILENT); }
    return O[key].clean(d);
  }
  const readPlace = async (api, key, bank, i, bytes = O[key].size) => {
    try { return await readBytes(api, L.placeAddr(key, bank, i), bytes, bank ? { timeout: 700, retries: 1 } : {}); } catch (err) { if (err?.cancelled) throw err; throw new Error(/^Incomplete/.test(err.message) ? err.message : bank ? NO_CARD : SILENT); }
  };

  // ---------------------------------------------------------------- what is played
  /** The numbers of a patch or keyboard patch, sent: the unit loads its timbres and rhythm set, or its chords. */
  const LOADS = { performance: [...PARTS.map((p) => [`p${p}_timbre`, 'patch', p]), ['r_set', 'rhythm', 0]], ...(u220 ? {} : { keyboard: [['chord1', 'chord', 0], ['chord2', 'chord', 1]] }) };
  const numbers = (ctx, key, d) => (LOADS[key] ?? []).map(([k]) => L.oneMsg(devOf(ctx), key, byKey(key, k), d));
  const loaded = (ctx, key) => { for (const [, other] of LOADS[key] ?? []) stale(ctx, other); };
  const whole = (ctx, key, d, n = nOf(key)) => [...L.liveMsgs(devOf(ctx), key, d, n), ...numbers(ctx, key, d)];
  function sendParam(key) {
    return (p, _v, d, ctx) => {
      const other = LOADS[key]?.find(([k]) => k === p.key);
      if (other && (other[1] === 'rhythm' || other[2] === nOf(other[1]))) stale(ctx, other[1]);
      return L.oneMsg(devOf(ctx), key, p, d, nOf(key));
    };
  }
  /** U-20: a stored sound patch chosen by program change, as on its panel: it loads the timbres and the rhythm set, and later numbers,
   *  from the same memory. False when that did not work: control channel Off or also a part's (its timbre would change), no reply. */
  async function chosen(api, key, bank, i, d) {
    const ctx = api.g.ctx;
    if (key !== 'performance' || !has(ctx, 'system')) return false;
    const ch = readParam(ctx.data.system, byKey('system', 'ctrl'));
    if (ch > 15 || [...PARTS.map((p) => `p${p}_ch`), 'r_ch'].some((k) => readParam(d, byKey(key, k)) === ch)) return false;
    try {
      await api.g.client.send(Uint8Array.from([0xc0 | ch, i + 64 * bank]));
      const now = O[key].clean(await readBytes(api, O[key].live[0], O[key].size));
      return now.every((v, k) => v === d[k]);
    } catch (err) { if (err?.cancelled) throw err; return false; }
  }
  /** Plays a stored patch: with its own timbres and rhythm set (chords) from the memory it lies in. */
  async function play(api, key, bank, i) {
    const d = O[key].clean(await readPlace(api, key, bank, i)), ctx = api.g.ctx;
    if (u220) api.send(whole(ctx, key, d));
    else if (!(await chosen(api, key, bank, i, d))) {
      const parts = [];
      for (const [k, other, n] of LOADS[key] ?? []) parts.push([other, n, O[other].clean(await readPlace(api, other, bank, readParam(d, byKey(key, k))))]);
      api.send([...L.liveMsgs(devOf(ctx), key, d, nOf(key)), ...parts.flatMap(([other, n, x]) => L.liveMsgs(devOf(ctx), other, x, n))]);
    }
    loaded(ctx, key);
    api.g.setObjectData?.(key, d);
  }

  // ---------------------------------------------------------------- the pages
  const BANKS = u220 ? [[0, 'Internal']] : [[0, 'Internal'], [1, 'RAM card']];
  const NAME_HELP = 'Letters, digits, spaces and punctuation, but not @ \\ ^ ` | ~';
  function object(key, page, what, plural, more) {
    const o = O[key];
    return {
      key, page, label: page, size: o.size, init: o.init, params: o.params, cols: 2,
      fetch: (api) => readLive(api, key), sendParam: sendParam(key),
      sendAll: { label: 'Send', title: `Play it on the ${NAME} without storing it${LOADS[key] ? `. Its ${key === 'keyboard' ? 'chords are' : 'timbres and rhythm set are'} loaded from the memory by their numbers` : ''}`, build: (d, ctx) => { loaded(ctx, key); return whole(ctx, key, o.clean(d)); } },
      receive: (raw, d) => L.apply(L.parse(raw), d, key, nOf(key)),
      toSyx: (d, ctx) => L.liveMsgs(devOf(ctx), key, o.clean(d), nOf(key)),
      fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === key)?.data ?? null,
      ...(o.name ? {
        name: U.getName, nameField: { length: 12, chars: U.NAME_CHARS, help: NAME_HELP, get: U.getName, set: U.withName, send: (d, ctx) => L.nameMsg(devOf(ctx), key, d, nOf(key)) },
        slots: {
          label: plural, banks: BANKS, count: o.count, slotLabel: (b, i) => L.placeLabel[key](b, i), needs: 'reply', storeNeeds: 'sysex', name: U.getName,
          fetch: async (api, b, i) => o.clean(await readPlace(api, key, b, i)),
          fetchName: async (api, b, i) => U.getName(await readPlace(api, key, b, i, 12)),
          store: (b, i, ctx, d) => L.placeMsgs(devOf(ctx), key, b, i, o.clean(d)),
          storeQuestion: (b, i, ctx) => { const n = ctx?.names?.[key]?.get?.(`${b}:${i}`); return `Replace ${what} ${L.placeLabel[key](b, i)}${n ? ` ${n}` : ''}?${b ? ' The card must be in and not write protected.' : ''}`; },
          stored: async (api, b, i, d) => { const want = o.clean(d), got = await readPlace(api, key, b, i); return got.every((v, k) => v === want[k]); },
          play: (api, b, i) => play(api, key, b, i),
        },
      } : { mainlib: false }),
      ...more,
    };
  }
  const performance = object('performance', u220 ? 'Patch' : 'Sound patch', 'patch', 'Patches', {
    icon: '\u25a6', autoLoad: true, namesFrom: ['patch', 'rhythm'], groupInfo: { [G.chorus]: { envelope: false }, [G.reverb]: { envelope: false } },
    sections: [{ key: 'common', label: 'Common' }, ...PARTS.map((p) => ({ key: `part${p}`, label: `Part ${p + 1}` })), { key: 'rhythm', label: 'Rhythm part' }], sectionLabel: 'Part',
    multi: {
      page: 'MIDI channels', label: 'Parts', count: 7, section: (i) => (i < 6 ? `part${i}` : 'rhythm'), partLabel: (i) => (i < 6 ? `Part ${i + 1}` : 'Rhythm'),
      columns: [{ label: 'Channel', params: ['Rx Ch'], role: 'channel' }, { label: 'Plays', params: ['Timbre', 'Rhythm Set'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output Asgn'] }, { label: 'Keys', params: ['Key Range Lo', 'Key Range Hi'] }, { label: 'Voices kept', params: ['Voice Reserve'] }],
      on: (i, d) => readParam(d, byKey('performance', i < 6 ? `p${i}_ch` : 'r_ch')) < 16, channels: L.channels,
      note: u220 ? 'Parts on the same channel play together. Program changes on a part\'s channel choose its timbre, on the Rx Control Ch (Setup page) the patch.' : 'Parts on the same channel play together. Program changes on a part\'s channel choose its timbre, on the Rx Control Ch (Sound) the sound patch.',
    },
    linkedParts: { object: 'patch', target: (role) => { const n = Number(/\d/.exec(String(role))?.[0]) - 1; return PARTS.includes(n) ? String(n) : null; } },
    note: `Six timbres and a rhythm set, by their numbers. Changes are heard at once and stay out of the memory until you store them.${u220 ? '' : ' With a card patch chosen on the U-20, the numbers are those of the card.'}`,
    toCommon: TR.patchToCommon, fromCommon: TR.patchFromCommon,
  });
  const onePart = object('patch', 'Timbre', 'timbre', 'Timbres', {
    icon: '\u25c6', groupInfo: { [G.level]: { envelope: false }, [G.vib]: { envelope: false } }, layout: [G.tone, G.level, G.pitch, G.vib].map((group) => ({ group })),
    target: { label: 'Edit', title: 'The part whose timbre this page shows and changes', value: () => String(timbre), options: () => PARTS.map((p) => [String(p), `Timbre of part ${p + 1}`]), set: (v) => { timbre = Number(v) || 0; } },
    note: 'The sound of one part of the patch. Store it to keep it: a patch holds only the numbers of its timbres.',
    generator: { exclude: ['media'] },
    toCommon: TR.timbreToCommon, fromCommon: TR.timbreFromCommon,
  });
  onePart.slots.autoNames = [0];
  const rhythm = object('rhythm', 'Rhythm set', 'rhythm set', 'Rhythm sets', {
    icon: '\u25cf', groupInfo: { [G.level]: { envelope: false } },
    sections: [{ key: 'common', label: 'Common' }, ...U.RHYTHM_KEYS.map((k) => ({ key: `k${k}`, label: `${U.keyName(k)} (${k})` }))], sectionLabel: 'Key',
    note: 'A sound for each key from B1 to D7. Store it to keep it: a patch holds only its number.',
    toCommon: TR.rhythmToCommon, fromCommon: TR.rhythmFromCommon,
  });
  rhythm.slots.autoNames = [0];

  const system = object('system', 'Setup', 'setup', '', {
    icon: '\u2699', autoLoad: true, fetch: readSetup,
    note: `Kept at once. The ${NAME} takes its SysEx Device ID and Rx SysEx from its panel only.`,
    sendParam: (_p, _v, d, ctx) => L.setupMsg(devOf(ctx), O.system.clean(d)),
    sendAll: { label: 'Send', title: `Replace the setup of the ${NAME}`, build: (d, ctx) => L.setupMsg(devOf(ctx), O.system.clean(d)) },
    toSyx: (d, ctx) => L.setupMsg(devOf(ctx), O.system.clean(d)),
  });
  const only = [];
  if (u220) {
    only.push(object('map', 'Program maps', 'maps', '', {
      icon: '\u21c4', sections: U.mapSections, sectionLabel: 'Map', namesFrom: ['performance', 'patch', 'rhythm'],
      note: 'What a program change chooses, and which key plays which instrument of the rhythm set. The Setup page chooses the maps. Changes are kept at once.',
      sendParam: (p, _v, d, ctx) => U.blocks(devOf(ctx), U.offsetAddr([7, 0, 0], p.offset), d.slice(p.offset, p.offset + 1)),
      sendAll: { label: 'Send', title: 'Replace all sixteen maps in the U-220', build: (d, ctx) => L.liveMsgs(devOf(ctx), 'map', O.map.clean(d)) },
    }));
    performance.slots.autoNames = [0];
  } else {
    only.push(object('keyboard', 'Keyboard patch', 'keyboard patch', 'Keyboard patches', {
      icon: '\u2328', autoLoad: true, namesFrom: ['chord'], layout: ['Keys', 'Chords', 'Arpeggio', 'MIDI', 'Controllers'].map((group) => ({ group })),
      note: 'What the U-20\'s own keys, pedals and controls send. Changes stay out of the memory until you store them. With a card keyboard patch chosen on the U-20, the chord numbers are those of the card.', mainlib: false,
    }), object('chord', 'Chords', 'chord', 'Chords', {
      icon: '\u266b', layout: U.chordLayout, mainlib: false,
      target: { label: 'Edit', title: 'The chord this page shows and changes', value: () => String(chord), options: () => [['0', 'Chord 1'], ['1', 'Chord 2']], set: (v) => { chord = Number(v) || 0; } },
      note: 'The notes each key plays while the chord button is on, for a key played in the octave of C4. Up to eight a key.',
      // the first empty place ends a chord: a key's notes move to the front, and go out together
      sendParam: (p, _v, d, ctx) => { const x = O.chord.clean(d), at = 12 + ((p.offset - 12) & ~7), msgs = []; d.set(x); for (let n = 0; n < 8; n++) msgs.push(L.oneMsg(devOf(ctx), 'chord', O.chord.params[at - 12 + n], x, chord)); return msgs; },
    }));
    only[1].slots.autoNames = [0];
  }

  // ---------------------------------------------------------------- files, dumps, monitor text
  const LIVE = { performance: 'Patch being played', patch: 'Timbre of part', rhythm: 'Rhythm set being played', map: 'Program maps', keyboard: 'Keyboard patch being played', chord: 'Chord being played', system: 'Setup' };
  const PLACES = { performance: 'Patch', patch: 'Timbre', rhythm: 'Rhythm set', keyboard: 'Keyboard patch', chord: 'Chord' };
  const liveLabel = (a) => (a.key === 'patch' ? `${LIVE.patch} ${a.n + 1}` : a.key === 'chord' ? `Chord ${a.n + 1} being played` : LIVE[a.key]);
  function libraryItems(msgs) {
    const xs = msgs.map((m) => L.parse(m)), out = [], used = new Set();
    for (const a of L.areas) {
      const mine = xs.map((x, k) => (x?.kind === 'block' && x.key === a.key && x.live === !!a.live && (a.live ? x.n === a.n : x.bank === a.bank) ? k : -1)).filter((k) => k >= 0);
      if (!mine.length) continue;
      const all = new Uint8Array(a.bytes), seen = new Uint8Array(a.bytes), size = O[a.key].size;
      for (const k of mine) xs[k].data.forEach((v, i) => { all[xs[k].at + i] = v; seen[xs[k].at + i] = 1; });
      const dev = xs[mine[0]].dev, good = [];
      for (let i = 0; i * size < a.bytes; i++) {
        if (!seen.subarray(i * size, (i + 1) * size).every(Boolean)) continue;
        const d = O[a.key].clean(all.slice(i * size, (i + 1) * size)); good.push(i);
        out.push(a.live ? { key: `${a.key}-${a.n}`, label: liveLabel(a), object: a.key, name: O[a.key].name ? U.getName(d) : '', data: d, msgs: L.liveMsgs(dev, a.key, d, a.n) }
          : { key: `${a.key}-${a.bank}-${i}`, label: `${PLACES[a.key]} ${L.placeLabel[a.key](a.bank, i)}`, object: a.key, name: U.getName(d), data: d, msgs: L.placeMsgs(dev, a.key, a.bank, i, d) });
      }
      // a message is accounted for when every object it touches is there whole
      for (const k of mine) { const from = Math.floor(xs[k].at / size), to = Math.floor((xs[k].at + xs[k].data.length - 1) / size); let ok = true; for (let i = from; i <= to; i++) ok &&= good.includes(i); if (ok) used.add(k); }
    }
    for (const x of out) x.msgs = x.msgs.map((m) => Uint8Array.from(m));
    const rest = msgs.filter((_, k) => !used.has(k));
    if (rest.length) out.push({ key: 'other', label: 'Other messages', object: null, name: '', msgs: rest });
    return out;
  }
  const areaAt = (addr) => { const at = addrToInt(addr); return L.areas.find((a) => at >= a.start && at < a.start + 2 * a.bytes); };
  const areaName = (a) => (a.live ? liveLabel(a).toLowerCase() : `${PLACES[a.key].toLowerCase()} memory${a.bank ? ' (RAM card)' : ''}`);
  function describe(raw) {
    if (!U.isOwn(raw)) return null;
    const dev = ` (device ID ${raw[2] + 1})`;
    if (raw[4] === 0x11) { const a = areaAt(Array.from(raw.slice(5, 8))); return `${NAME} request: ${a ? areaName(a) : 'a setting'}${dev}`; }
    const x = L.parse(raw);
    if (!x) return `${NAME} message${dev}`;
    if (x.kind === 'name') return `${NAME} ${LIVE[x.key]?.toLowerCase()}: name ${U.getName(x.data)}${dev}`;
    if (x.kind === 'one') {
      const { p, v } = x.items[0], d = new Uint8Array(O[x.key].size), one = p.options?.find(([o]) => o === (p.signed ? (v << 24) >> 24 : v - (p.bias ?? 0)))?.[1];
      writeParam(d, p, p.signed ? (v << 24) >> 24 : v - (p.bias ?? 0));
      const where = x.key === 'patch' ? `Timbre of part ${x.n + 1}` : x.key === 'chord' ? `Chord ${x.n + 1}` : p.part !== undefined ? `Part ${p.part + 1}` : x.key === 'rhythm' && p.section !== 'common' ? `Rhythm ${U.keyName(p.a2)}` : p.section === 'rhythm' ? 'Rhythm part' : '';
      return `${NAME}${where ? ` ${where}` : ''} ${p.label} ${one ?? p.format?.(readParam(d, p)) ?? readParam(d, p)}${x.items.length > 1 ? ' ...' : ''}${dev}`;
    }
    const size = O[x.key].size, a = L.areas.find((y) => y.key === x.key && (x.live ? y.n === x.n && y.live : y.bank === x.bank)), i = Math.floor(x.at / size);
    return `${NAME} ${x.live ? areaName(a) : `${PLACES[x.key].toLowerCase()} ${L.placeLabel[x.key](x.bank, i)}${x.at + x.data.length > (i + 1) * size ? ' and on' : ''}`}${dev}`;
  }
  const usable = (raw) => !!L.parse(raw);
  const plural = { performance: u220 ? 'Patches' : 'Sound patches', patch: 'Timbres', rhythm: 'Rhythm sets', keyboard: 'Keyboard patches', chord: 'Chords' };
  const areaLabel = (a) => (a.live ? liveLabel(a) : `${plural[a.key]}${u220 ? '' : a.bank ? ', RAM card' : ', internal'}`);
  const rank = ['system', 'map', 'keyboard', 'chord', 'performance', 'patch', 'rhythm'];
  // the setup first; what is played last, so a dump sent back also plays what was played
  const order = [...L.areas].sort((a, b) => (a.key === 'system' ? 0 : a.key === 'map' ? 1 : a.live ? 4 : 2 + a.bank) - (b.key === 'system' ? 0 : b.key === 'map' ? 1 : b.live ? 4 : 2 + b.bank) || rank.indexOf(a.key) - rank.indexOf(b.key) || (a.n ?? 0) - (b.n ?? 0));
  const requests = order.map((a) => ({ label: areaLabel(a), bytes: (ctx) => U.ask(devOf(ctx), a.addr, a.bytes) }));
  const fullDump = order.map((a) => {
    const n = Math.ceil(2 * a.bytes / U.BLOCK), playing = a.live && a.key !== 'system' && a.key !== 'map';
    return {
      request: areaLabel(a), expect: n, timeout: a.bank ? 1500 : 2500, quiet: 900, seconds: Math.max(1, Math.round(n * messageMs)),
      accept: (raw) => { const x = L.parse(raw); return x?.kind === 'block' && x.key === a.key && x.live === !!a.live && (a.live ? x.n === a.n : x.bank === a.bank); },
      ...(playing ? { entry: 'Being played' } : {}), ...(a.bank ? { group: 'RAM card', optional: true, silentOk: true } : {}),
    };
  });

  // ---------------------------------------------------------------- demo unit: does what the OS does with these messages
  function simulate() {
    const st = { dev: 16, area: L.areas.map((a) => new Uint8Array(a.bytes)) };
    const at = (key, live, n) => st.area[L.areas.findIndex((a) => a.key === key && !!a.live === live && (live ? a.n === n : a.bank === n))];
    const put = (key, bank, i, d) => at(key, false, bank).set(d, i * O[key].size), get = (key, bank, i) => at(key, false, bank).slice(i * O[key].size, (i + 1) * O[key].size);
    const setIn = (key, d, k, v) => writeParam(d, byKey(key, k), v);
    for (const bank of O.patch.banks.map((_, b) => b)) {
      for (let i = 0; i < 128; i++) { const n = (i + 60 * bank) % 128, d = U.withName(O.patch.init(), U.TONES[n]); setIn('patch', d, 'tone', n); put('patch', bank, i, d); }
      for (let i = 0; i < 64; i++) { const d = U.withName(O.performance.init(), `Demo ${i + 1 + 64 * bank}`); for (const p of PARTS) { setIn('performance', d, `p${p}_timbre`, (i * 6 + p) % 128); setIn('performance', d, `p${p}_reserve`, p < 5 ? 4 : 2); } setIn('performance', d, 'chType', i % 5); setIn('performance', d, 'rvType', i % 8); setIn('performance', d, 'r_set', i & 3); setIn('performance', d, 'r_reserve', 8); put('performance', bank, i, d); }
      for (let i = 0; i < 4; i++) { const d = U.withName(O.rhythm.init(), `Demo kit ${i + 1 + 4 * bank}`); U.RHYTHM_KEYS.forEach((k, j) => { setIn('rhythm', d, `k${k}_pan`, (j * 5 + i) % 15); }); put('rhythm', bank, i, d); }
      if (!u220) {
        for (let i = 0; i < 64; i++) { const d = U.withName(O.keyboard.init(), `Demo keys ${i + 1 + 64 * bank}`); setIn('keyboard', d, 'chord1', i & 7); setIn('keyboard', d, 'chord2', (i + 1) & 7); setIn('keyboard', d, 'arpType', i & 3); put('keyboard', bank, i, d); }
        const shapes = [[0, 4, 7], [0, 3, 7], [0, 4, 7, 10], [0, 3, 7, 10], [0, 4, 7, 11], [0, 5, 7], [-12, 0, 12], [0, 3, 6, 9]];
        shapes.forEach((s, i) => { const d = U.withName(O.chord.init(), `Demo chord ${i + 1}`); for (let k = 0; k < 12; k++) s.forEach((v, n) => setIn('chord', d, `n${k}_${n}`, k + v)); put('chord', bank, i, d); });
      }
    }
    at('system', true, 0).set(O.system.init());
    if (u220) at('map', true, 0).set(O.map.init());
    const from = { performance: 0, keyboard: 0 }; // the memory the patch being played was chosen from: its numbers load from there
    const load = (key, k, d) => { for (const [f, other, n] of LOADS[key] ?? []) if (!k || k === f) at(other, true, n).set(get(other, from[key], readParam(d, byKey(key, f)))); };
    const choose = (key, i, bank = 0) => { const d = get(key, bank, i); from[key] = bank; at(key, true, 0).set(d); load(key, null, d); };
    choose('performance', 0);
    if (!u220) choose('keyboard', 0);
    const setup = () => at('system', true, 0);
    return {
      state: { ...st, at, put, get, setup, noCard: false },
      handle(b) {
        const s = setup(), dev = s[5] & 31;
        if ((b[0] & 0xf0) === 0xc0) { // 1-64 internal; the U-20: 65-128 on its RAM card
          const ch = b[0] & 15, n = b[1], there = n < 64 || (!u220 && !this.state.noCard);
          if (there && ch === readParam(s, byKey('system', 'ctrl'))) choose('performance', n & 63, n >> 6);
          if (there && !u220 && ch === readParam(s, byKey('system', 'kbCtrl'))) choose('keyboard', n & 63, n >> 6);
          return [];
        }
        if (b[0] !== 0xf0) return null;
        if (!U.isOwn(b) || b[2] !== dev || !(s[5] & 0x20)) return [];
        if (b[4] === 0x11) {
          const addr = Array.from(b.slice(5, 8)), from = addrToInt(addr), a = areaAt(addr), len = addrToInt(Array.from(b.slice(8, 11)));
          if (!a || (a.bank && this.state.noCard)) return [];
          const i = st.area[L.areas.indexOf(a)], start = (from - a.start) >> 1;
          return U.blocks(dev, addr, i.slice(start, start + (len >> 1)));
        }
        const x = L.parse(b);
        if (!x) return [];
        if (x.kind === 'block') {
          const keep = s[5]; // its device ID and Rx SysEx are the panel's
          if (!(x.bank && this.state.noCard)) at(x.key, x.live, x.live ? x.n : x.bank).set(x.data, x.at);
          s[5] = keep;
          return [];
        }
        const d = at(x.key, true, x.n);
        d.set(L.apply(x, d, x.key, x.n));
        for (const { p } of x.items ?? []) load(x.key, p.key, d);
        return [];
      },
    };
  }

  const CARD_TEXT = u220 ? '' : ', internal and on the RAM card';
  return {
    simulate,
    coverage: u220
      ? 'Edits everything a U-220 patch, its six timbres and its rhythm set hold live, the sixteen program maps and the setup, and reads and stores the 64 patches, 128 timbres and 4 rhythm sets, with the names of its 128 tones and of the SN-U110 cards. From its own operating system (1.02, 1.01 and 1.00); checked against that running in an emulator, not on a real U-220.'
      : `Edits everything a U-20 sound patch, its six timbres, its rhythm set, a keyboard patch and its two chords hold live, and the setup, and reads and stores the memory${CARD_TEXT}, with the names of its 128 tones and of the SN-U110 cards. From its own operating system (3.03 and 1.03); checked against that running in an emulator, not on a real U-20.`,
    sysex: { manufacturer: [0x41], model: U.MODEL, deviceIdDefault: 16 },
    identity: false,
    unitSetup: [
      { name: 'Rx SysEx', value: 'On', where: MENU, required: true, need: 'everything this editor does.', more: 'The SysEx Device ID is 17 from the factory. The editor finds another one by itself.' },
      ...(u220 ? [] : [{ name: 'Write protect switch of the RAM card', value: 'Off', where: 'on the card', need: 'storing on the card.' }]),
    ],
    // The unit's MIDI buffer holds 256 bytes, and there are times it does not read it ("MIDI Buffer Full!" when it runs over, and
    // what came is lost):
    // - about 0.3 s (U-220) or 0.35 s (U-20) after a program change that loads a patch;
    // - about 80 ms (U-220) or 100 ms (U-20) after every message it sends (a reply, each message of a dump). A block is 138 bytes: the
    //   pause after a block keeps a second one from filling the buffer in that time;
    // - a block that comes while it prepares a reply is lost: nothing follows a request for 60 ms;
    // - after the rhythm set being played was read or written in blocks, it looks up the tones of all 64 keys: 0.2 s after the last
    //   such message, for 0.55 s (U-220) or 0.7 s (U-20). Each block of it waits that out, and so does what follows a read of it.
    // Single settings are small and wait in the buffer. A new timbre, rhythm set or chord is copied and its tones are looked up: the
    // pauses after those are for the order of things heard, not for the data.
    gapAfter: (b, ctx) => {
      if (has(ctx, 'system') && b[0] === (0xc0 | readParam(ctx.data.system, byKey('system', 'ctrl')))) return 700;
      if (!U.isOwn(b)) return 0;
      const played = b[5] === 0 && b[6] === 0x20, lookUp = u220 ? 900 : 1050; // 00 20 xx: the rhythm set being played
      if (b[4] === 0x11) return played ? Math.ceil(addrToInt(Array.from(b.slice(8, 11))) / U.BLOCK) * (u220 ? 130 : 165) + lookUp : 60;
      if (b[4] !== 0x12) return 0;
      const x = L.parse(b);
      if (x?.kind !== 'one') return played ? lookUp : u220 ? 25 : 60;
      const k = LOADS[x.key]?.find(([f]) => f === x.items[0].p.key);
      return !k ? 3 : k[1] === 'rhythm' ? 100 : 40;
    },
    isOwn: U.isOwn, recognise: usable, describe, libraryItems, requests, fullDump,
    isRequest: (raw) => U.isOwn(raw) && raw[4] === 0x11,
    skipOnSend: (raw) => (!U.isOwn(raw) || usable(raw) ? null : raw[4] === 0x11 ? 'request' : `not a ${NAME} setting`),
    /** For this unit's device ID (a setup holds the one in use: the unit keeps its own anyway); patches of the other unit get this one's velocities and outputs. */
    rewriteOnSend: (raw, ctx) => {
      const x = L.parse(raw), dev = devOf(ctx), addr = Array.from(raw.slice(5, 8));
      if (!x) return null;
      let data = x.data;
      if (x.key === 'system' && x.kind === 'block') { if (x.at || x.data.length < O.system.size) return []; data = O.system.clean(x.data, dev); }
      if (x.key === 'performance' && x.kind === 'block') data = U.adopt(Uint8Array.from(x.data), kind, x.at);
      return [U.write(dev, addr, x.kind === 'block' ? U.nib(data) : Array.from(raw.slice(8, -2)))];
    },
    sendQuestion: (msgs) => {
      const n = {};
      for (const x of msgs.map((m) => L.parse(m))) if (x?.kind === 'block' && !x.live) { const s = O[x.key].size; for (let i = Math.floor(x.at / s); i * s < x.at + x.data.length; i++) (n[x.key] ??= new Set()).add(`${x.bank}:${i}`); }
      const all = Object.entries(n).filter(([, s]) => s.size);
      return all.reduce((c, [, s]) => c + s.size, 0) > 1 ? `This replaces ${all.map(([k, s]) => `${s.size} ${s.size > 1 ? plural[k].toLowerCase() : PLACES[k].toLowerCase()}`).join(', ')} in the memory of the ${NAME}.` : null;
    },
    objects: [performance, onePart, rhythm, ...only, system],
    midiNotes: [
      u220 ? 'Program changes on the Rx Control Ch choose patches 1-64, straight or through a program map.' : 'Program changes on the Rx Control Ch (Sound) choose sound patches, on the Rx Control Ch (Kybd) keyboard patches: 1-64 internal, 65-128 on the RAM card.',
      'Program changes on a part\'s channel choose its timbre, on the rhythm part\'s channel the rhythm set.',
      'Controllers 1 modulation, 7 volume, 10 pan, 64 hold, those the patch gives to its three parameters, and aftertouch, channel and polyphonic.',
    ],
    _test: { L, readSetup, readPlace, setTimbre: (n) => { timbre = n; }, setChord: (n) => { chord = n; } },
  };
}
