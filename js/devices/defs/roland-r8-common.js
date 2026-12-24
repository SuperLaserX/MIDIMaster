// Roland R-8 (OS 2.02) and R-8 MkII (OS 1.0.3): the editor both share. From the units' own operating systems, run in an
// emulator (tools/roland/r8/machine.mjs, tests/roland-r8-emu.test.js); docs/devices/roland-r8.md.
//
// - Every setting has its own address: a change sends the values of that setting only. The units keep it at once.
// - They take SysEx only with EXCLSV RX at ON and while the sequencer is stopped, and send no identity. The device ID
//   is the INST SECTION receive channel less 1: when nothing answers, the editor asks with the other 15.
// - After an answer a unit takes no request for about 80 ms: the reads here wait 120 ms.
// - Patterns: the R-8 answers a request for one pattern with pattern 00 whatever was asked (OS 2.02), so it is asked
//   for all 100 (about 20 s) and the editor keeps them. It does not check that a pattern fits its memory either: a
//   pattern that does not fit damages others, so a send is counted against the patterns read first. The MkII answers
//   for one pattern and leaves out a pattern that does not fit: the editor reads it back.
// - Songs travel as one block for all ten: a send reads the block first and writes nothing when that fails.
import * as D from './roland-r8-data.js';
import * as S from './roland-r8-seq.js';
import { soundTranslators, nativeTranslators } from './roland-r8-translate.js';
import { gmNoteOf } from '../generic/groove/model.js';

const { upTo } = D;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GAP = 120; // ms after an answer before the next request or message: the units take nothing for some 80 ms
const REGIONS = ['sound parameters', 'copy instruments', 'ROM card data', 'performance parameters', 'Feel patches', 'pad instruments', 'levels', 'MIDI settings', 'system settings'];
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
/** Two patterns with the same settings and notes (the unit sets byte 8 of the settings itself). */
const samePattern = (a, b) => !!a && !!b && sameBytes(a.ev, b.ev) && a.hdr.every((v, i) => i === 8 || v === b.hdr[i]);

/** The definition of a model: 'r8' or 'mk2'. */
export function r8Def(key) {
  const m = D.MODELS[key], NAME = m.name, L = D.LAYOUT(m), N = m.patterns;
  const devOf = (ctx) => (ctx?.deviceId ?? 9) & 15;
  const SILENT = `The ${NAME} does not answer. Set EXCLSV RX to ON (MIDI, 4 FUNCTION) and stop the sequencer.`;
  const ALL_SECONDS = m.wide ? 30 : 20;

  // ------------------------------------------------------------------ what is known of the unit
  const live = { g: null }; // the unit read last (names in lists)
  const states = new WeakMap();
  /** patterns: n -> { hdr, ev } as last read or sent; whole: every pattern is in it; songs: the ten as last read. */
  const stateOf = (x) => { const k = x?.loadedKeys ?? x?.loaded ?? x ?? states; if (!states.has(k)) states.set(k, { patterns: new Map(), whole: false, songs: null, found: false, last: 0, g: null, pass: null }); return states.get(k); };
  const has = (ctx, k) => !!(ctx?.data?.[k] && ctx.loaded?.has(k));
  const keep = (ctx, k, d) => { if (!ctx?.data) return; ctx.data[k] = d; ctx.loaded?.add?.(k); };
  const copiesOf = (ctx) => (has(ctx, 'sounds') ? D.copyNames(m, ctx.data.sounds) : null);
  const patternName = (s, n) => { const p = s?.patterns.get(n); return p ? S.headerOf(p.hdr).name.trimEnd() : ''; };
  const patternLabel = (s, n) => `${S.patternCode(m, n)} ${patternName(s, n)}`.trim();
  const liveState = () => (live.g ? stateOf(live.g) : null);

  // ------------------------------------------------------------------ reading
  /** One request; parsed answers go to take(x) (true: it belongs) until whole(). */
  async function ask(api, bytes, take, whole, { timeout = 1500, quiet = 500 } = {}) {
    const { g } = api, s = stateOf(g);
    live.g = g; s.g = g;
    const wait = s.last + GAP - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      await g.client.request(Uint8Array.from(bytes), { collect: (_m, raw) => { const x = D.parse(m, raw); return !!x && !!take(x); }, complete: whole, quiet, resolveOnQuiet: true, timeout });
    } catch (err) {
      if (!/^No reply/.test(err?.message ?? '')) throw err; // nothing came: the caller sees what it has
    } finally { s.last = Date.now(); }
  }
  /** After its own answer the unit takes nothing for some 80 ms: a send that follows a read waits. */
  const rest = async (g) => { const wait = stateOf(g).last + GAP - Date.now(); if (wait > 0) await sleep(wait); };
  /** Finds the device ID: the unit answers on its INST SECTION channel only. */
  async function find(api) {
    const { g } = api, s = stateOf(g), first = devOf(g.ctx);
    if (s.found) return;
    for (const dev of [first, ...upTo(16).filter((c) => c !== first)]) {
      let have = 0;
      await ask(api, D.request(m, dev, D.regionAddr(8, 0), 6), (x) => { if (x.region !== 8) return false; have += x.data.length; return true; }, () => have >= 6, { timeout: dev === first ? 700 : 250, quiet: 150 });
      if (!have) continue;
      if (dev !== first) { g.deviceId = dev; api.toast?.(`The ${NAME} receives on channel ${dev + 1} (INST SECTION): device ID ${dev} set.`, 'good', 5000); }
      s.found = true;
      return;
    }
    throw new Error(SILENT);
  }
  const silent = (g) => { stateOf(g).found = false; return new Error(SILENT); };
  async function readRange(api, region, off, size) {
    const out = new Uint8Array(size);
    let have = 0;
    const take = (x) => { if (x.region !== region || x.off < off || x.off >= off + size) return false; const part = x.data.slice(0, off + size - x.off); out.set(part, x.off - off); have += part.length; return true; };
    await ask(api, D.request(m, devOf(api.g.ctx), D.regionAddr(region, off), size), take, () => have >= size, { timeout: 2500 });
    if (!have) throw silent(api.g);
    if (have < size) throw new Error('Part of the data did not arrive. Read it again.');
    return out;
  }
  async function readObject(api, k) {
    await find(api);
    const d = D.init(m, k);
    for (const s of L[k].segs) d.set(await readRange(api, s.region, s.off, s.size), s.at);
    const x = D.clean(m, k, d);
    keep(api.g.ctx, k, x);
    return x;
  }
  /** The patterns' settings as the Pattern settings page holds them: 18 bytes a pattern. */
  function headersOf(s) {
    const d = new Uint8Array(S.HEADER * N);
    for (const n of upTo(N)) d.set(S.cleanHeader(s?.patterns.get(n)?.hdr ?? S.emptyRaw().hdr), S.HEADER * n);
    return d;
  }
  /** The editor's copy of the patterns changed: the Pattern settings page and the lists follow. */
  const told = (g, s) => { if (s.whole || g.loadedKeys?.has('patterns')) g.setObjectData?.('patterns', headersOf(s)); g.emit?.('names', 'patterns'); };
  /** All patterns (about 20 / 30 seconds). */
  async function readAllPatterns(api) {
    await find(api);
    const { g } = api, s = stateOf(g), rd = S.patternReader(m);
    g.setBusy?.(1, `Reading all ${N} patterns: about ${ALL_SECONDS} seconds`);
    await ask(api, S.allPatternsRequest(m, devOf(g.ctx)), (x) => { if (x.region !== 10) return false; rd.add(x); return true; }, () => rd.count() >= N, { timeout: 3000, quiet: 1500 });
    if (!rd.count()) throw silent(g);
    if (rd.count() < N) throw new Error(`Only ${rd.count()} of ${N} patterns arrived. Read them again.`);
    s.patterns = rd.all(); s.whole = true;
    told(g, s);
    return s.patterns;
  }
  /** One pattern (R-8 MkII). */
  async function readPattern(api, n) {
    await find(api);
    const { g } = api, s = stateOf(g), rd = S.patternReader(m);
    await ask(api, S.patternRequest(m, devOf(g.ctx), n), (x) => { if (x.region !== 10) return false; rd.add(x); return true; }, () => rd.has(n), { timeout: 2000, quiet: 800 });
    const raw = rd.raw(n);
    if (!raw) { if (rd.count()) throw new Error('Part of the pattern did not arrive. Read it again.'); throw silent(g); }
    s.patterns.set(n, raw);
    told(g, s);
    return raw;
  }
  const getPattern = async (api, n, again = false) => {
    const s = stateOf(api.g);
    if (!again && s.patterns.has(n)) return s.patterns.get(n);
    return m.onePattern ? readPattern(api, n) : (await readAllPatterns(api)).get(n);
  };
  async function readSongs(api) {
    await find(api);
    const { g } = api, s = stateOf(g), rd = S.songReader();
    await ask(api, S.songRequest(m, devOf(g.ctx)), (x) => { if (x.region !== 9) return false; rd.add(x); return true; }, () => rd.whole(), { timeout: 2500, quiet: 800 });
    const songs = rd.whole() ? S.parseSongs(rd.bytes()) : null;
    if (!songs) { if (rd.bytes()) throw new Error('Part of the songs did not arrive. Read them again.'); throw silent(g); }
    s.songs = songs;
    return songs;
  }

  // ------------------------------------------------------------------ the pages
  const io = (k) => ({
    size: L[k].size, init: () => D.init(m, k), params: D.paramsOf(m, k),
    fetch: (api) => readObject(api, k),
    // `with`: the settings the unit's panel changes together with this one go in the same send
    sendParam: (p, _v, d, ctx) => [p, ...(p.with?.(d) ?? []).map((key) => D.paramsOf(m, k).find((q) => q.key === key))].flatMap((q) => D.paramMessage(m, k, devOf(ctx), q, d)),
    receive: (raw, d) => D.apply(m, k, D.parse(m, raw), d),
    toSyx: (d, ctx) => D.messagesOf(m, k, devOf(ctx), D.clean(m, k, d)),
    fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === k)?.data ?? null,
  });
  const sendAll = (k, what) => ({ label: 'Send', title: `Replace ${what} in the ${NAME}`, memory: true, build: (d, ctx) => D.messagesOf(m, k, devOf(ctx), D.clean(m, k, d)) });
  const nameSend = (k, at, n) => (d, ctx) => D.write(m, devOf(ctx), D.addressOf(m, k, at), d.subarray(at, at + n));
  const copyAt = (i) => L.sounds.segs[4].at + D.COPIES * m.iw + D.NAME_LEN * i;

  const sounds = {
    key: 'sounds', page: 'Instruments', icon: '\u25c6', label: 'Instruments', ...io('sounds'), cols: 3,
    // a copy instrument shows the name read from the unit
    sections: D.soundSections(m).map((x, n) => (n >= m.copyAt && n < m.cardAt ? { key: x.key, get label() { return D.instLabel(m, n, copiesOf(live.g?.ctx)); } } : x)),
    sectionLabel: 'Instrument',
    nameField: upTo(D.COPIES).map((i) => ({
      label: 'Name', length: D.NAME_LEN, chars: D.NAME_CHARS, help: `Up to 7 characters. ${D.NAME_HELP}`, section: `i${m.copyAt + i}`, card: D.G.copy,
      get: (d) => D.getCopyName(m, d, i), set: (d, t) => D.setCopyName(m, d, i, t), send: nameSend('sounds', copyAt(i), D.NAME_LEN),
    })),
    note: `${m.internal} internal instruments, 26 copies (C) and 26 of a ROM card (E). The unit keeps each change at once.`,
    sendAll: sendAll('sounds', 'the settings of all instruments'),
    ...soundTranslators(m),
  };
  const pads = {
    key: 'pads', page: 'Pads', icon: '\u25a6', label: 'Pads', ...io('pads'), cols: 4,
    sections: D.padSections,
    note: 'The instrument and the performance parameters of each pad. PITCH, DECAY and NUANCE are added to the values of the instrument.',
    sendAll: sendAll('pads', 'all pad settings'),
    ...nativeTranslators(m, 'pads', 'pad settings'),
  };
  const lanes = { VELO: 'VELO', DECAY: 'DECAY', PITCH: 'PITCH', NUANCE: 'NUANCE' };
  const feel = {
    key: 'feel', page: 'Feel', icon: '\u223f', label: 'Feel patches', ...io('feel'), cols: 4,
    sections: D.feelSections,
    groupInfo: { [D.FG.groove]: { wide: true, note: 'What the groove adds to VELO, DECAY, PITCH and NUANCE at each step. TYPE is the number of steps. STEP is the length of a step.', steps: { lanes, end: 'TYPE' } } },
    note: 'A Feel patch changes up to 8 instruments while a pattern plays: by a groove (GRV) and at random (RND). Each pattern selects its Feel patch.',
    sendAll: sendAll('feel', 'all 8 Feel patches'),
    ...nativeTranslators(m, 'feel', 'Feel patches'),
  };
  const midi = {
    key: 'midi', page: 'MIDI', icon: '\u21c4', label: 'MIDI', ...io('midi'), cols: 3, mainlib: false,
    sections: D.midiSections,
    multi: {
      page: 'MIDI channels', label: 'PFM sections', count: 4, section: (i) => `pfm${i}`, partLabel: (i) => `PFM SECTION ${i + 1}`,
      columns: [{ label: 'Channel', params: ['RECEIVE CHANNEL'], role: 'channel' }, { label: 'Instrument', params: ['INST'], role: 'patch' }, { label: 'Keys change', params: ['PARAM', 'CENTER', 'KYBD FL'] }, { label: 'Controller', params: ['CONTROL', 'CONTROL PARAM'] }],
      on: (i, d) => d[i] < 16, channels: [...upTo(16).map((c) => [c, String(c + 1)]), [16, 'OFF']],
      note: `A PFM section plays one instrument from a keyboard. The INST SECTION plays every instrument by its NOTE NUMBER: set its channel on the ${NAME} (MIDI, 2).`,
    },
    note: 'EXCLSV RX and the INST SECTION channel are not in MIDI data: set them on the unit. Transmit channels and note numbers are on the Instruments page.',
    sendAll: sendAll('midi', 'the MIDI settings'),
  };
  const macroInfo = Object.fromEntries(upTo(10).map((n) => [`MACRO ${n}`, { wide: true, note: 'One pad hit plays these steps in a row. RVL: the velocity of a step, relative to the hit.', steps: { lanes: { NOTE: 'NOTE', RVL: 'RVL' }, end: 'Steps' } }]));
  const system = {
    key: 'system', page: 'System', icon: '\u2699', label: 'System', ...io('system'), cols: 3, mainlib: false, autoLoad: true,
    ...(D.systemSections(m) ? { sections: D.systemSections(m), groupInfo: macroInfo } : {}),
    note: m.wide ? 'The unit keeps each change at once.' : 'The unit keeps each change at once. FUNCTION: the keys a users function presses. MACRO: the steps of a macro note.',
    sendAll: sendAll('system', 'the system settings'),
  };

  // ------------------------------------------------------------------ pattern settings
  const H = S.HEADER, T = 'TIME', SW = 'SWING SET', FL = 'FLAM SET', FE = 'FEEL';
  const bankOf = (b, i) => (b === 'B' ? 100 : 0) + i;
  const GET_FIRST = 'Press Get from device first: nothing is sent for a pattern that is not read.';
  const patParams = upTo(N).flatMap((n) => {
    // `after`: a change of one value can limit another (POINT and DELAY, Note and Beats), so the page is drawn again
    const o = H * n, mk = (k, label, group, p) => ({ key: `${k}_${n}`, label, group, section: `p${n}`, pattern: n, len: 1, size: 1, after: (_d, _v, ctx) => (stateOf(ctx).patterns.has(n) ? null : GET_FIRST), ...p });
    return [
      mk('beats', 'Beats', T, { offset: o + 9, min: 1, max: 64, control: 'number', dynamic: (d) => ({ max: 2 * S.DENOMS[Math.max(1, Math.min(7, d[o + 10])) - 1] }), help: 'The first number of T on the display. A bar holds two whole notes at most.' }),
      mk('denom', 'Note', T, { offset: o + 10, options: S.DENOMS.map((v, i) => [i + 1, `/${v}`]), control: 'list', help: 'The second number of T on the display.' }),
      mk('bars', 'Bars', T, { offset: o + 11, min: 1, max: 99, control: 'number', help: 'Notes after the last bar are removed from the pattern.' }),
      mk('delay', 'DELAY', SW, { offset: o + 14, bits: 5, min: 0, max: 23, control: 'number', dynamic: (d) => ({ max: S.maxDelay(Math.max(1, d[o + 14] >> 5)) }), help: '0: no swing. The highest value depends on POINT.' }),
      mk('point', 'POINT', SW, { offset: o + 14, shift: 5, bits: 3, options: D.STEPS.map((l, i) => [i + 1, l]), control: 'list' }),
      mk('intvl', 'INTVL', FL, { offset: o + 15, bits: 5, min: 0, max: 31, control: 'number', help: '0: no flam.' }),
      mk('ratio', 'RATIO', FL, { offset: o + 15, shift: 5, bits: 3, options: S.RATIOS.map((l, i) => [i, l]), control: 'list' }),
      mk('feel', 'FEEL', FE, { offset: o + 17, get: (d) => (d[o + 17] < 8 ? d[o + 17] : -1), set: (d, v) => { d[o + 17] = v < 0 ? 0xff : v; }, options: [[-1, '*'], ...upTo(8).map((i) => [i, String(i)])], control: 'list', help: 'The Feel patch the pattern plays with. *: none.' }),
    ];
  });
  /** The messages that write pattern n with the settings in d (its notes as the editor holds them). */
  function headerSend(n, d, ctx) {
    const s = stateOf(ctx), old = s.patterns.get(n);
    if (!old) return null;
    const hdr = S.cleanHeader(d.subarray(H * n, H * n + H)), ev = S.tidyEvents(m, hdr, old.ev);
    hdr[12] = (ev.length / S.EVENT) & 255; hdr[13] = (ev.length / S.EVENT) >> 8; // the notes inside the new length
    d.set(hdr, H * n);
    const raw = { hdr, ev };
    s.patterns.set(n, raw);
    // the Pattern page may hold this pattern with notes that are not sent: it gets the settings, its notes stay
    const ps = s.g?.grooveState?.pattern;
    if (ps?.pattern && bankOf(ps.bank, ps.index) === n) { const x = S.patternModel(m, raw); ps.pattern = { ...ps.pattern, name: x.name, timeSig: x.timeSig, length: x.length, r8: x.r8 }; }
    s.g?.emit?.('names', 'patterns');
    return S.patternMessages(m, devOf(ctx), n, raw);
  }
  const text8 = (d, at) => String.fromCharCode(...Array.from(d.subarray(at, at + 8), (c) => (c >= 32 && c < 127 ? c : 32))).replace(/\s+$/, '');
  const put8 = (d, at, t) => { const o = Uint8Array.from(d), s = [...String(t ?? '')].filter((c) => D.NAME_CHARS.includes(c)).slice(0, 8).join('').padEnd(8); for (let k = 0; k < 8; k++) o[at + k] = s.charCodeAt(k); return o; };
  const NAME8 = `Up to 8 characters. ${D.NAME_HELP}`;
  const patterns = {
    key: 'patterns', page: 'Pattern settings', icon: '\u2261', label: 'Pattern settings', size: H * N, init: () => headersOf(null), params: patParams, cols: 4, mainlib: false, fetchOnOpen: false,
    // a pattern shows with its name once it is read
    sections: upTo(N).map((n) => ({ key: `p${n}`, get label() { return patternLabel(liveState(), n); } })), sectionLabel: 'Pattern',
    nameField: upTo(N).map((n) => ({ label: 'PTN NAME', length: 8, chars: D.NAME_CHARS, help: NAME8, section: `p${n}`, card: T, get: (d) => text8(d, H * n), set: (d, t) => put8(d, H * n, t), send: (d, ctx) => headerSend(n, d, ctx) })),
    note: `Name, time, swing, flam and Feel patch of each pattern. Get from device reads all ${N} patterns: about ${ALL_SECONDS} seconds. A change sends the pattern again, with its notes.`,
    fetch: async (api) => headersOf({ patterns: await readAllPatterns(api) }),
    sendParam: (p, _v, d, ctx) => headerSend(p.pattern, d, ctx),
    warning: (ctx) => (stateOf(ctx).whole ? null : GET_FIRST),
  };

  // ------------------------------------------------------------------ song settings
  const R = 11; // name 8, TEMPO switch, tempo, level
  const songData = (songs) => { const d = new Uint8Array(R * S.SONGS); (songs ?? []).forEach((s, i) => { d.set(Array.from(s.name.padEnd(8).slice(0, 8), (c) => c.charCodeAt(0)), R * i); d.set([s.tempoOn, s.tempo, s.level], R * i + 8); }); return d; };
  const initSongs = () => songData(upTo(S.SONGS).map(() => ({ name: '--------', tempoOn: 0, tempo: 120, level: 32 })));
  const songParams = upTo(S.SONGS).flatMap((i) => {
    const o = R * i, group = `SONG ${i}`, mk = (k, label, p) => ({ key: `${k}_${i}`, label, group, len: 1, size: 1, ...p });
    return [
      mk('tempoOn', 'TEMPO', { offset: o + 8, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', help: 'ON: the song starts at its own tempo.' }),
      mk('tempo', 'Tempo', { offset: o + 9, min: 20, max: 250, control: 'number', help: 'The tempo the song starts at, with TEMPO at ON.' }),
      mk('level', 'LEVEL', { offset: o + 10, min: 0, max: 32, control: 'number', help: 'The level the song starts at.' }),
    ];
  });
  /** Reads the ten songs, puts `change(songs)` into them and writes them all; nothing is written when the read fails. */
  async function changeSongs(api, change) {
    const { g } = api, list = await readSongs(api);
    change(list);
    const bytes = S.buildSongs(m, list);
    await rest(g);
    api.send(S.songMessages(m, devOf(g.ctx), bytes));
    stateOf(g).songs = list;
    if (g.loadedKeys?.has('songs')) g.setObjectData?.('songs', songData(list));
  }
  const songs = {
    key: 'songs', page: 'Song settings', icon: '\u266b', label: 'Song settings', size: R * S.SONGS, init: initSongs, params: songParams, cols: 2, mainlib: false, notLive: true,
    nameField: upTo(S.SONGS).map((i) => ({ label: `SONG ${i} name`, length: 8, chars: D.NAME_CHARS, help: NAME8, get: (d) => text8(d, R * i), set: (d, t) => put8(d, R * i, t) })),
    note: 'Name, first tempo and first level of the ten songs. Store sends them. The parts of a song and SONG CHAIN are on the Song page.',
    fetch: async (api) => songData(await readSongs(api)),
    actions: [{
      label: 'Store', title: `Read the songs of the ${NAME}, put these settings into them and send them back`,
      run: async (api) => {
        const d = Uint8Array.from(api.data);
        await changeSongs(api, (list) => list.forEach((s, i) => { s.name = text8(d, R * i).padEnd(8); s.tempoOn = d[R * i + 8] & 1; s.tempo = d[R * i + 9]; s.level = d[R * i + 10]; }));
        api.toast?.('Songs stored', 'good', 1500);
      },
    }],
  };

  // ------------------------------------------------------------------ Pattern and Song pages
  const parts = S.partsOf(m);
  async function padList(api) {
    const ctx = api.g.ctx, d = has(ctx, 'pads') ? ctx.data.pads : await readObject(api, 'pads');
    return upTo(5).flatMap((b) => upTo(16).map((p) => [b, p, D.getPadInst(m, d, b, p)]));
  }
  const groove = {
    pages: ['pattern', 'song'], ppq: S.PPQ, parts: S.patternModel(m).parts,
    kits: async (kit, api) => { const part = parts.find((p) => p.key === kit) ?? parts[0]; return S.kitOf(m, part, await padList(api), copiesOf(api.g.ctx)); },
    // an instrument sounds by its NOTE NUMBER on the INST SECTION channel, which is the device ID; without the
    // Instruments page read, the editor does not know the note and plays nothing
    audition: (part, note, vel, ctx) => {
      const p = parts.find((x) => x.key === part?.key) ?? parts[0], n = p.base + note;
      if (!has(ctx, 'sounds')) return [];
      const at = L.sounds.segs[3].at + 2 * n, d = ctx.data.sounds;
      return d[at + 1] & 1 ? [[0x90 | devOf(ctx), d[at] & 127, Math.max(1, Math.min(127, vel))]] : [];
    },
    patterns: {
      label: 'Pattern', banks: m.wide ? [['A', 'A'], ['B', 'B']] : [['P', 'Patterns']], count: 100,
      slotLabel: (b, i) => patternLabel(liveState(), bankOf(b, i)),
      empty: () => S.patternModel(m),
      open: (api, b, i) => { live.g = api.g; const raw = stateOf(api.g).patterns.get(bankOf(b, i)); return raw ? S.patternModel(m, raw) : null; },
      read: async (api, b, i) => S.patternModel(m, await getPattern(api, bankOf(b, i), true)),
      write: async (api, b, i, model) => {
        const { g } = api, s = stateOf(g), n = bankOf(b, i), { raw, report } = S.patternOf(m, model);
        await find(api);
        const free = S.freeBlocks(m, s.patterns, n);
        if (!m.onePattern) {
          // the R-8 has no check of its own
          if (free === null) throw new Error(`Press Get first. The ${NAME} does not check its pattern memory: the editor must know how much is free.`);
          if (S.needBlocks(m, raw.ev.length) > free) throw new Error(`The pattern has ${raw.ev.length / S.EVENT} notes. The pattern memory has room for ${Math.max(0, free * 16 - 1)}.`);
        }
        await rest(g);
        api.send(S.patternMessages(m, devOf(g.ctx), n, raw));
        if (m.onePattern) {
          // the MkII leaves out a pattern that does not fit
          const old = s.patterns.get(n), back = await readPattern(api, n);
          if (!samePattern(back, raw)) {
            // the editor knows the bank: the pattern fits, so the messages came too far apart for the unit
            const late = free !== null && S.needBlocks(m, raw.ev.length) <= free;
            if (old && samePattern(back, old)) s.patterns.set(n, old); else s.patterns.set(n, back);
            throw new Error(late ? `The ${NAME} did not take the pattern. Send it again.` : `The ${NAME} did not take the pattern: pattern memory ${n < 100 ? 'A' : 'B'} is full.`);
          }
        }
        s.patterns.set(n, raw);
        told(g, s);
        return report;
      },
      writable: () => true,
      lengths: () => upTo(99).map((k) => [k + 1, `${k + 1} bar${k ? 's' : ''}`]),
      limits: { grid: 1, length: 99 * 768, maxEvents: S.maxEvents(m), velocity: [1, 127] },
      noteFields: S.NOTE_FIELDS,
      getTitle: () => (m.onePattern ? 'Read this pattern from the unit' : `Read all ${N} patterns from the unit: about ${ALL_SECONDS} seconds. The ${NAME} cannot send one pattern alone`),
      note: () => (m.onePattern
        ? 'Stop the unit before Get or Send. Name, time, swing, flam and Feel patch are on the Pattern settings page.'
        : `Stop the unit before Get or Send. Get reads all ${N} patterns (about ${ALL_SECONDS} seconds): then each pattern opens at once. Name, time, swing, flam and Feel patch are on the Pattern settings page.`),
    },
    songs: {
      label: 'Song', count: S.SONGS, slotLabel: (i) => `SONG ${i} ${liveState()?.songs?.[i]?.name.trimEnd() ?? ''}`.trim(),
      read: async (api, i) => S.songModel(m, (await readSongs(api))[i]),
      write: async (api, i, song) => { const p = S.songParts(m, song); await changeSongs(api, (list) => { list[i].parts = p; list[i].chain = song.loop ?? -1; }); },
      patternChoices: (ctx) => { const s = stateOf(ctx); return upTo(N).map((n) => [n, patternLabel(s, n)]); },
      pattern: async (api, v) => S.patternModel(m, await getPattern(api, v)),
      repeats: [1, 99], columns: S.SONG_COLUMNS, maxSteps: S.MAX_PARTS,
      loop: { label: 'SONG CHAIN', options: [[-1, 'OFF'], ...upTo(S.SONGS).map((k) => [k, `SONG ${k}`])] },
      tempo: (api, i) => { const s = stateOf(api.g).songs?.[i]; return s?.tempoOn ? s.tempo : null; },
      note: 'A row is a pattern. TEMPO and LEVEL change the song before the row plays. Send reads all ten songs first, then stores them. A repeat of several parts shows written out. Name, first tempo and first level are on the Song settings page.',
    },
    transport: {
      tempo: { min: 20, max: 250, step: 1 }, start: () => [0xfa], cont: () => [0xfb], stop: () => [0xfc], clock: 'always',
      unitNote: `The ${NAME} plays the pattern or song selected on its panel. It follows the editor with SYNC MODE at MIDI (System page).`,
    },
  };

  // ------------------------------------------------------------------ files, dumps, monitor text
  function libraryItems(msgs) {
    const out = [], used = new Set(), xs = msgs.map((q) => D.parse(m, q));
    for (const k of Object.keys(L)) {
      const have = new Uint8Array(L[k].size), d = D.init(m, k), ks = [];
      xs.forEach((x, i) => {
        for (const p of D.placesOf(m, x).filter((q) => q.key === k)) {
          d.set(p.data, p.at); have.fill(1, p.at, p.at + p.data.length);
          // the ROM card's name is shown only: its message stays with the card data
          if (!L[k].segs.find((s) => p.at >= s.at && p.at < s.at + s.size)?.fixed && !ks.includes(i)) ks.push(i);
        }
      });
      if (!ks.length || !L[k].segs.every((s) => s.fixed || have.subarray(s.at, s.at + s.size).every(Boolean))) continue;
      ks.forEach((i) => used.add(i));
      const o = OBJECTS.find((x) => x.key === k);
      out.push({ key: k, label: o.label, object: k, name: '', data: D.clean(m, k, d), msgs: ks.map((i) => msgs[i]) });
    }
    // (a message of the MIDI region can hold values of the Instruments page and of the MIDI page: both items have it)
    const group = (region, k, label) => { const ks = xs.map((x, i) => (x?.region === region ? i : -1)).filter((i) => i >= 0); if (ks.length) { ks.forEach((i) => used.add(i)); out.push({ key: k, label, object: null, name: '', msgs: ks.map((i) => msgs[i]) }); } };
    group(2, 'card', 'ROM card data'); group(9, 'songs', 'Songs'); group(10, 'patterns', 'Patterns');
    const rest = msgs.filter((_, i) => !used.has(i));
    if (rest.length) out.push({ key: 'other', label: 'Other messages', object: null, name: '', msgs: rest });
    return out;
  }
  const slotOf = (x) => Math.floor(x.off / S.patternSpan(m));
  function describe(raw) {
    if (!D.isOwn(m, raw)) return null;
    const dev = ` (device ${raw[2]})`, a = raw[5];
    const n = a >= 2 ? Math.floor((((raw[5] << 21) | (raw[6] << 14)) - D.PATTERN_ADDR) / S.patternSpan(m)) : 0;
    const one = a >= 2 && n < N && (raw[4] === 0x12 || ((raw[9] << 21) | (raw[10] << 14) | (raw[11] << 7) | raw[12]) <= S.patternSpan(m));
    const what = a === 1 ? 'songs' : a >= 2 ? (one ? `pattern ${S.patternCode(m, n)}` : 'patterns') : REGIONS[raw[6]] ?? 'data';
    if (raw[4] === 0x11) return `${NAME} request: ${what}${dev}`;
    const x = D.parse(m, raw);
    if (!x) return `${NAME} message${dev}`;
    if (x.region <= 8) {
      for (const p of D.placesOf(m, x)) {
        const q = D.paramsOf(m, p.key).find((y) => y.offset === p.at && y.len === p.data.length && !y.readOnly);
        if (q) return `${NAME} ${q.group} ${q.label}${dev}`;
      }
    }
    return `${NAME} ${what}, ${x.data.length} values${dev}`;
  }
  const usable = (raw) => !!D.parse(m, raw);
  const whole = new WeakMap(); // a dump step's answers -> what they hold so far
  const step = (label, entry, seconds, region, bytes, done) => ({
    label, entry, seconds, gap: 150, timeout: 2500, quiet: region === 10 ? 1500 : 800,
    bytes, accept: (raw) => D.parse(m, raw)?.region === region,
    expect: (got) => { let w = whole.get(got); if (!w) { w = done(); whole.set(got, w); } for (; w.i < got.length; w.i++) w.add(D.parse(m, got[w.i])); return w.whole(); },
  });
  const counter = (size) => () => { let n = 0; return { i: 0, add: (x) => { n += x?.data.length ?? 0; }, whole: () => n >= size }; };
  const ENTRY = ['Instruments', 'Instruments', 'ROM card data', 'Pads', 'Feel patches', 'Pads', 'Instruments', 'Instruments and MIDI', 'System'];
  const fullDump = [
    ...upTo(9).map((r) => step(REGIONS[r][0].toUpperCase() + REGIONS[r].slice(1), ENTRY[r], Math.ceil(m.sizes[r] / 1500) + 1, r, (ctx) => D.request(m, devOf(ctx), D.regionAddr(r), m.sizes[r]), counter(m.sizes[r]))),
    step('Songs', 'Songs', 2, 9, (ctx) => S.songRequest(m, devOf(ctx)), () => { const rd = S.songReader(); return { i: 0, add: (x) => rd.add(x), whole: () => rd.whole() }; }),
    step('Patterns', 'Patterns', ALL_SECONDS + 2, 10, (ctx) => S.allPatternsRequest(m, devOf(ctx)), () => { const rd = S.patternReader(m); return { i: 0, add: (x) => rd.add(x), whole: () => rd.count() >= N }; }),
  ];
  const requests = fullDump.map(({ label, bytes }) => ({ label, bytes }));

  // ------------------------------------------------------------------ a list of messages sent back (Branch Library)
  // The page calls rewriteOnSend for every message, then skipOnSend for every message, then tidySend, then
  // sendQuestion; afterSend when all has gone. Patterns need the whole list: which fit is settled at the first skipOnSend.
  const isPattern = (x) => x?.region === 10;
  /** The patterns in a list of messages: n -> { hdr, ev } (the last of each; one that is not whole is left out). */
  const patternsIn = (msgs) => { const rd = S.patternReader(m); for (const q of msgs) { const x = D.parse(m, q); if (isPattern(x)) rd.add(x); } return rd.all(); };
  const blank = S.emptyRaw();
  const NOT_READ = 'pattern messages (first read the patterns: Pattern settings, Get from device)', NO_ROOM = 'pattern messages (no room in the pattern memory)', NOT_WHOLE = 'pattern messages (part of the pattern is missing)';
  /**
   * The patterns of a list that cannot go: n -> why. Every place of the list is emptied first, so the patterns must fit
   * beside the others the unit holds. The R-8 does not check: without its patterns read, only a list of all 100 goes.
   * The MkII checks by itself: without its patterns read, all go and are read back.
   */
  function leftOut(s, set) {
    const left = new Map();
    for (const from of m.wide ? [0, 100] : [0]) {
      const mine = [...set.keys()].filter((n) => n >= from && n < from + 100).sort((a, b) => a - b);
      const others = upTo(100).map((i) => from + i).filter((n) => !set.has(n));
      if (others.some((n) => !s.patterns.has(n))) { if (!m.onePattern) for (const n of mine) if (set.get(n).ev.length) left.set(n, NOT_READ); continue; }
      let free = S.BLOCKS - others.reduce((a, n) => a + S.blocksOf(s.patterns.get(n).ev.length), 0);
      for (const n of mine) { const len = set.get(n).ev.length; if (S.needBlocks(m, len) <= free) free -= S.blocksOf(len); else left.set(n, NO_ROOM); }
    }
    return left;
  }
  function rewriteOnSend(raw, ctx) {
    const x = D.parse(m, raw);
    if (!x) return null;
    const s = stateOf(ctx), data = Array.from(x.data), fn = L.midi.segs[1].off;
    if (!s.pass || s.pass.left) s.pass = { rd: S.patternReader(m), left: null };
    if (isPattern(x)) s.pass.rd.add(x);
    // a function switch value over 15 would switch CH MESSAGE to PGM CHANGE off
    if (x.region === 7 && x.off <= fn && fn < x.off + data.length) data[fn - x.off] &= 15;
    return [D.message(m, devOf(ctx), 0x12, [...D.addr4(x.addr), ...data])];
  }
  function skipOnSend(raw, ctx) {
    if (!D.isOwn(m, raw)) return null;
    const x = D.parse(m, raw);
    if (!x) return raw[4] === 0x11 ? 'request' : `not ${NAME} data`;
    if (!isPattern(x)) return null;
    const s = stateOf(ctx), pass = (s.pass ??= { rd: S.patternReader(m), left: null });
    pass.left ??= leftOut(s, pass.rd.all());
    const n = slotOf(x);
    return pass.left.get(n) ?? (pass.rd.has(n) ? null : NOT_WHOLE);
  }
  /** Every place of the patterns in the list is emptied first, then the patterns follow: the memory has room while they arrive. */
  function tidySend(msgs, ctx) {
    const xs = msgs.map((q) => D.parse(m, q));
    if (!xs.some(isPattern)) return msgs;
    const s = stateOf(ctx), set = patternsIn(msgs), go = [...set.keys()].sort((a, b) => a - b);
    // the editor's copy and the Pattern settings page no longer say what the unit holds: afterSend reads again
    for (const n of go) s.patterns.delete(n);
    s.whole = false; ctx?.loaded?.delete?.('patterns');
    const dev = devOf(ctx), bytes = (list) => list.map((q) => Uint8Array.from(q));
    return [
      ...msgs.filter((_, i) => !isPattern(xs[i])),
      ...go.flatMap((n) => bytes(S.patternMessages(m, dev, n, blank))),
      ...go.filter((n) => !samePattern(set.get(n), blank)).flatMap((n) => bytes(S.patternMessages(m, dev, n, set.get(n)))),
    ];
  }
  function sendQuestion(msgs) {
    const xs = msgs.map((q) => D.parse(m, q)), slots = new Set(xs.filter(isPattern).map(slotOf)), songsToo = xs.some((x) => x?.region === 9);
    if (!slots.size && !songsToo) return null;
    const what = [slots.size ? `${slots.size === N ? `all ${N}` : slots.size} pattern${slots.size > 1 ? 's' : ''}` : '', songsToo ? 'all 10 songs' : ''].filter(Boolean).join(' and ');
    return `This replaces ${what} in the ${NAME}. Stop the sequencer first.${slots.size ? ' After the send, the editor reads the patterns back.' : ''}`;
  }
  /** After a list with patterns went out: they are read back and compared. */
  async function afterSend(api, msgs) {
    const sent = patternsIn(msgs);
    if (!sent.size) return null;
    const { g } = api, s = stateOf(g), lost = [], unread = [], code = (n) => `pattern ${S.patternCode(m, n)}`;
    try {
      if (!m.onePattern || sent.size > 30) await readAllPatterns(api); else { g.setBusy?.(1, 'Reading the patterns back'); for (const n of sent.keys()) await readPattern(api, n); }
    } catch { /* what was not read is listed */ } finally { g.setBusy?.(0); }
    for (const [n, raw] of sent) { const got = s.patterns.get(n); if (!got) unread.push(code(n)); else if (!samePattern(got, raw)) lost.push(code(n)); }
    return { checked: sent.size, lost, unread };
  }

  // ------------------------------------------------------------------ demo unit: does what the OS does with these messages
  function simulate() {
    const regions = m.sizes.map((n) => new Uint8Array(n)), start = Object.fromEntries(Object.keys(L).map((k) => [k, D.init(m, k)]));
    // our own layout: the pads play the instruments in their order; the usual drums have their General MIDI notes
    const padParams = D.paramsOf(m, 'pads').filter((p) => p.label === 'INST' && p.bank < 5), taken = new Set();
    for (const p of padParams) p.set(start.pads, Math.min(m.insts - 1, 16 * p.bank + p.pad));
    for (const p of D.paramsOf(m, 'sounds').filter((q) => q.label === 'NOTE NUMBER' && q.inst < m.internal)) {
      const note = gmNoteOf(D.kindWord(m.names[p.inst]));
      if (note != null && !taken.has(note)) { taken.add(note); p.set(start.sounds, note); }
    }
    for (const k of Object.keys(L)) for (const s of L[k].segs) regions[s.region].set(start[k].subarray(s.at, s.at + s.size), s.off);
    // a kick, a snare and a hi-hat of our own, on the first instruments of their kind
    const first = (kind) => Math.max(0, m.names.findIndex((n) => D.kindWord(n) === kind)), kick = first('Kick'), snare = first('Snare'), hat = first('Closed hi-hat');
    const beat = (name, hits) => {
      const model = S.patternModel(m);
      model.name = name; delete model.r8;
      model.events = hits.map(([inst, tick, vel]) => { const p = parts.find((x) => inst >= x.base && inst < x.base + x.count); return { part: p.key, tick, note: inst - p.base, vel }; });
      return S.patternOf(m, model).raw;
    };
    const st = {
      dev: 9, on: true, regions,
      patterns: new Map(upTo(N).map((n) => [n, S.emptyRaw()])),
      songs: upTo(S.SONGS).map(() => ({ name: '--------', tempoOn: 0, tempo: 120, level: 32, chain: -1, parts: new Uint8Array(0) })),
    };
    st.patterns.set(0, beat('DEMO 1', [...upTo(8).map((i) => [hat, 48 * i, i & 1 ? 70 : 100]), [kick, 0, 110], [kick, 192, 100], [snare, 96, 110], [snare, 288, 110]]));
    st.patterns.set(1, beat('DEMO 2', [...upTo(16).map((i) => [hat, 24 * i, i & 3 ? 60 : 100]), [kick, 0, 110], [kick, 144, 90], [kick, 240, 100], [snare, 96, 110], [snare, 288, 110]]));
    st.songs[0] = { name: 'DEMO    ', tempoOn: 1, tempo: 110, level: 32, chain: -1, parts: S.bytesOf(m, S.tokensFrom([{ pattern: 0, repeats: 3 }, { pattern: 1, repeats: 1 }])) };
    const rd = { p: S.patternReader(m), s: S.songReader() };
    const sendPattern = (n) => S.patternMessages(m, st.dev, n, st.patterns.get(n));
    /** The MkII's own check: a pattern that does not fit its memory is left out. */
    const fits = (n, raw) => { const f = S.freeBlocks(m, st.patterns, n); return f === null || S.needBlocks(m, raw.ev.length) <= f; };
    return {
      state: st,
      handle(b) {
        if (b[0] !== 0xf0) return null;
        if (!D.isOwn(m, b) || b[2] !== st.dev || !st.on) return [];
        const addr = (b[5] << 21) | (b[6] << 14) | (b[7] << 7) | b[8], size = (b[9] << 21) | (b[10] << 14) | (b[11] << 7) | b[12];
        if (b[4] === 0x11) {
          if (b[5] === 0 && b[6] < 9) {
            const off = addr & 0x3fff, n = Math.min(size, m.sizes[b[6]] - off);
            return n > 0 ? D.write(m, st.dev, addr, regions[b[6]].subarray(off, off + n)) : [];
          }
          if (b[5] === 0) return [];
          if (b[5] === 1) return S.songMessages(m, st.dev, S.buildSongs(m, st.songs));
          if (addr === D.PATTERN_ADDR && size === N * S.patternSpan(m)) return upTo(N).flatMap(sendPattern);
          // one pattern: the MkII sends it, the R-8 sends pattern 00 whatever was asked (OS 2.02)
          const n = (addr - D.PATTERN_ADDR) / S.patternSpan(m);
          return Number.isInteger(n) && n >= 0 && n < N && size === S.patternSpan(m) ? sendPattern(m.onePattern ? n : 0) : [];
        }
        const x = D.parse(m, b);
        if (!x) return [];
        if (x.region <= 8) regions[x.region].set(x.data.slice(0, Math.max(0, m.sizes[x.region] - x.off)), x.off);
        else if (x.region === 9) { if (rd.s.add(x)) st.songs = S.parseSongs(rd.s.bytes()) ?? st.songs; } else {
          const n = rd.p.add(x);
          if (n >= 0 && (!m.onePattern || fits(n, rd.p.raw(n)))) st.patterns.set(n, rd.p.raw(n));
        }
        return [];
      },
    };
  }

  const OBJECTS = [sounds, pads, feel, patterns, songs, midi, system];
  return {
    simulate,
    coverage: `Edits every setting the ${NAME} sends over MIDI: the instruments (sound parameters, levels, MIDI channels, note numbers, copy instruments), pads, Feel patches, MIDI and system settings${m.wide ? '' : ', users functions and macro notes'}, and reads and writes its patterns and songs. From its own operating system (${m.os}); checked against that system running in an emulator, not on a real ${NAME}.`,
    sysex: { manufacturer: [0x41], model: [m.model], deviceIdDefault: 9 },
    identity: false,
    unitSetup: [
      { name: 'EXCLSV RX', value: 'ON', where: 'MIDI, 4, SELECT until EXCLSV RX shows, +1/ON', required: true, need: 'everything this editor does.', more: 'The device ID is the INST SECTION receive channel less 1 (MIDI, 2). The editor finds it by itself.' },
      { name: 'Sequencer', value: 'Stopped', where: 'START/STOP', required: true, need: 'reading and sending.', more: `The ${NAME} takes no SysEx while a pattern or song plays.${m.wide ? '' : ' If its display shows "Check sum error", press EXIT.'}` },
    ],
    // what the unit sends on its own (MIDI, 8 BULK DUMP), for the pages that are not open
    answer: (raw, ctx) => {
      const x = D.parse(m, raw);
      if (x && x.region <= 8) for (const k of Object.keys(L)) if (has(ctx, k)) { const d = D.apply(m, k, x, ctx.data[k]); if (d) keep(ctx, k, d); }
      return null;
    },
    // the pause after a message has arrived. Both units take a pattern of the largest size with 2 ms between its
    // messages, and show "MIDI buffer full" with none. The R-8 waits for the next message as long as it takes. The MkII
    // drops the pattern when the next message starts more than some 45 ms after the last: its pause is short.
    gapAfter: (b) => {
      if (!D.isOwn(m, b) || b[4] !== 0x12) return 0;
      if (b[5] === 0) return 20;
      if (b[5] === 1) return 40;
      return m.wide ? 10 : 40;
    },
    isOwn: (raw) => D.isOwn(m, raw), recognise: usable, describe, libraryItems, requests,
    isRequest: (raw) => D.isOwn(m, raw) && raw[4] === 0x11,
    fullDump,
    rewriteOnSend, skipOnSend, tidySend, sendQuestion, afterSend,
    objects: OBJECTS,
    groove,
    midiNotes: [
      'The INST SECTION plays each instrument by its NOTE NUMBER, on its receive channel. A pad sends the note on the TRANSMIT CHANNEL of its instrument.',
      'A PFM section plays one instrument over the keyboard. The keys and one controller change PITCH, DECAY, NUANCE or PAN.',
      'MODUL is controller 1. CTRL-1 to CTRL-4 are controllers 16 to 19. CTRL-5 to CTRL-8 are controllers 80 to 83.',
      'With PGM CHANGE at ON, a program change selects the pattern in Pattern Play mode. In Song Play mode it selects the Feel patch (1 to 8; 128: none).',
      'MIDI Start, Stop, Continue and clock: with SYNC MODE at MIDI.',
    ],
    _test: { m, stateOf, find, readObject, readAllPatterns, readPattern, readSongs, headerSend, changeSongs, leftOut, patternsIn, live },
  };
}
