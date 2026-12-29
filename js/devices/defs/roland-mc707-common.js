// Roland MC-707 and MC-101: the ZEN-Core tones and drum kits of the loaded project, and the tracks by controllers.
// The program is encrypted and Roland publishes no System Exclusive for them. The addresses come from tests that others
// made on both units and published; every setting inside a tone or kit from Roland's ZEN-Core maps and the readable
// tables of the update. Not checked on a unit. What is known from where: docs/devices/roland-mc707.md.
//
//   export default mcGroove({ id, name, model: last byte of the model ID, tracks, ... })
//
// One request brings one answer of up to 64 bytes. The answers carry a damaged address (written() below), and two blocks
// next to each other can look the same: so requests go out one by one, and an answer counts by its turn, address and size.

import { addrToInt, dt1, intToAddr, parseDt1, rq1 } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { zencore, nameOf, setName, instByName, NAME_LENGTH } from './zencore-layout.js';
import { zencoreTranslator } from './zencore-translate.js';
import { zencoreViews } from './zencore-views.js';
import { zencoreSim } from './zencore-sim.js';
import { zencoreFiles } from './zencore-files.js';
import { zencoreBanksPage } from './zencore-banks.js';
import { withPanel } from './zencore-panel.js';
import { table, transport, upTo } from './roland-air-control.js';
import { mcSamplesPage } from './roland-mc707-samples.js';

const BB = 128 * 128; // one step of the second address byte
const at = (aa, bb = 0) => (aa * 128 + bb) * BB;
const two = (n) => String(n).padStart(2, '0');
export const PIECE = 64; // the units answer in messages of up to 64 data bytes
const CLIPS = 16;
const PER = CLIPS + 1; // a track's 16 clips, then the track's own sound
const AREA_TRACKS = 8; // the addresses are the MC-707's on both units
const AREA = { tone: { base: at(0x30), step: 2 * BB }, kit: { base: at(0x32, 0x10), step: 3 * BB } };

/** Where a sound is: bank 0 the tracks' own (i: the track), bank t the clips of track t. */
export const slotAddress = (kind, bank, i) => AREA[kind].base + (bank === 0 ? i * PER + CLIPS : (bank - 1) * PER + i) * AREA[kind].step;
/** Which sound an address belongs to: { kind, base, bank, i }, or null. */
export function owner(a) {
  for (const [kind, k] of Object.entries(AREA)) {
    const n = Math.floor((a - k.base) / k.step);
    if (n < 0 || n >= AREA_TRACKS * PER) continue;
    const t = Math.floor(n / PER), c = n % PER;
    return { kind, base: k.base + n * k.step, ...(c === CLIPS ? { bank: 0, i: t } : { bank: t + 1, i: c }) };
  }
  return null;
}
/** The address as the units write it into an answer: the number behind the four 7-bit bytes in four 8-bit ones, their top bits cut off. */
export const written = (a) => [24, 16, 8, 0].map((k) => (a >>> k) & 0x7f);

/** The parts of an object that one answer each brings: [{ addr, off, n }]. No value of several bytes is cut in two. */
export function piecesOf(L) {
  if (L.pieces) return L.pieces;
  const inside = new Uint8Array(L.size); // 1: this byte goes on with the value before it
  for (const p of L.params) for (let i = 1; i < (p.nibbles || p.size || 1); i++) inside[p.offset + i] = 1;
  const out = [];
  for (const b of L.blocks) for (let o = 0; o < b.size;) {
    let n = Math.min(PIECE, b.size - o);
    while (o + n < b.size && inside[b.off + o + n]) n--;
    out.push({ addr: b.addr + o, off: b.off + o, n });
    o += n;
  }
  return (L.pieces = out);
}

/** The first byte of the system block that matters here, and what its beginning holds (one published answer of an MC-101). */
const SYSTEM = { id: 0x0a, channels: 0x0b };

export function mcGroove(cfg) {
  const { id: ID, name: UNIT, tracks: TRACKS } = cfg;
  const MODEL = [0, 0, 0, cfg.model];
  // the instruments of the MC-707's readable files: groups 0 and 2. The reference manual lists DRY and MFX as a compressor's outputs
  const Z = zencore({ model: MODEL, chunk: PIECE, insts: [0, 2], limits: { comp_output_assign: 1 } });
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

  // ------------------------------------------------------------------ reading and writing
  /** Is raw the answer to a request for n bytes from address a? Its data, or null. */
  function answer(raw, a, n) {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok || p.data.length !== n) return null;
    return [intToAddr(a), written(a)].some((x) => x.every((b, i) => b === p.addr[i])) ? p.data : null;
  }
  async function ask(client, dev, a, n, { tries = 3, timeout = 1200, pause = 700 } = {}) {
    for (let t = 0; ; t++) {
      let data = null;
      try {
        await client.request(Uint8Array.from(rq1(MODEL, dev, intToAddr(a), n)), { match: (m, raw) => { data ??= answer(raw ?? m.raw, a, n); return !!data; }, timeout });
        return data;
      } catch (err) {
        if (err.cancelled || client.hold || t + 1 >= tries) throw err;
        await wait(pause); // an answer that comes late could be taken for the next one
      }
    }
  }
  /** A whole sound, piece by piece; never a part of one. */
  Z.read = async (client, dev, L, base, options) => {
    const d = new Uint8Array(L.size);
    for (const x of piecesOf(L)) d.set(await ask(client, dev, base + x.addr, x.n, options), x.off);
    return d;
  };
  const message = (dev, base, x, data) => dt1(MODEL, dev, intToAddr(base + x.addr), Array.from(data.subarray(x.off, x.off + x.n)));
  Z.write = (dev, L, base, data) => piecesOf(L).map((x) => message(dev, base, x, data));
  const change = Z.change;
  Z.change = (dev, L, base, p, data) => {
    if (!p.sends) return change(dev, L, base, p, data);
    const { block } = Z.locate(L, p.offset); // a new effect type goes out with its settings
    return piecesOf(L).filter((x) => x.off >= block.off && x.off < block.off + block.size).map((x) => message(dev, base, x, data));
  };

  const TR = zencoreTranslator(Z, { id: ID, model: UNIT });
  const V = zencoreViews(Z, TR);
  const F = zencoreFiles(Z);

  // ------------------------------------------------------------------ the two sound pages
  const WORD = { tone: 'tone', kit: 'drum kit' };
  const slotName = (kind, bank, i) => (bank === 0 ? `Track ${i + 1} ${WORD[kind]}` : `Track ${bank} clip ${two(i + 1)}`);
  const banks = [[0, 'Tracks'], ...upTo(TRACKS).map((t) => [t + 1, `Track ${t + 1} clips`])];
  const countOf = (bank) => (bank === 0 ? TRACKS : CLIPS);

  function soundObject(kind, spec) {
    const target = { bank: 0, i: kind === 'kit' ? 0 : 1 };
    const address = (bank, i) => slotAddress(kind, bank, i), word = WORD[kind];
    const nameAt = (ctx, bank, i) => String(ctx?.names?.[spec.key]?.get?.(`${bank}:${i}`) ?? '').trim();
    const holds = (ctx, bank, i) => { const n = nameAt(ctx, bank, i); return n ? ` It holds "${n}".` : ''; };
    const slot = V.slot(kind, address);
    return {
      ...V[kind]({ base: () => address(target.bank, target.i), isBase: (a) => { const o = owner(a); return o?.kind === kind ? o.base : null; }, what: UNIT, channel: (g) => channelAt(g?.ctx ?? g, target) }),
      receive: undefined, // an answer nobody asked for could belong to two places
      ...spec,
      namesFrom: [spec.key],
      target: {
        label: 'Edit', title: `The ${word} of a track or of one of its clips, in the loaded project`,
        options: (ctx) => banks.flatMap(([b]) => upTo(countOf(b)).map((i) => [`${b}:${i}`, `${slotName(kind, b, i)} ${nameAt(ctx, b, i)}`.trim()])),
        value: () => `${target.bank}:${target.i}`,
        set: (v) => { [target.bank, target.i] = String(v).split(':').map(Number); },
      },
      sendAll: {
        label: `Send to ${UNIT}`, title: `Write the whole ${word} into the one selected under Edit`,
        question: (data, ctx) => `Write this ${word} into ${slotName(kind, target.bank, target.i)}?${holds(ctx, target.bank, target.i)}`,
        build: (data, ctx) => Z.write(ctx.deviceId, Z[kind], address(target.bank, target.i), data),
      },
      note: () => `Changes go straight into the loaded project: save it on the ${UNIT} to keep them. ${target.bank === 0 ? `Heard on a ${kind === 'kit' ? 'drum' : 'tone'} track whose Sound Source is TRACK.` : `Heard when the track's Sound Source is CLIP and this clip plays.`}`,
      slots: {
        ...slot, label: kind === 'tone' ? 'Tones' : 'Drum kits', banks, count: countOf, slotLabel: (b, i) => slotName(kind, b, i), needs: 'sysex',
        fetch: async (api, bank, i) => { const d = await slot.fetch(api, bank, i); Object.assign(target, { bank, i }); return d; },
        fetchName: async (api, bank, i) => nameOf(Uint8Array.from(await ask(api.g.client, api.ctx.deviceId, address(bank, i), NAME_LENGTH))),
        storeQuestion: (bank, i, ctx, data) => `Store "${nameOf(data)}" into ${slotName(kind, bank, i)}?${holds(ctx, bank, i)}`,
        note: () => `Part of the loaded project: save it on the ${UNIT} to keep a change.`,
      },
      _target: target,
    };
  }

  // ------------------------------------------------------------------ the tracks by controllers
  // The MIDI implementation chart (1.60) and the update notes (1.80: CC 93 is the chorus / delay send). The unit sends its knobs, nothing else.
  const NOT_KNOWN = -1, SCATTER = 60;
  const G = (t) => `Track ${t + 1}`;
  const CONTROLS = [
    ['level', 'Volume', 7, 100], ['pan', 'Pan', 10, 64, (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0')],
    ['filter', 'FILTER knob', 80, 64], ['mod', 'MOD knob', 81, 64], ['fx', 'FX knob', 82, 64], ['sound', 'SOUND knob', 83, 64],
    ['cutoff', 'Cutoff', 74, 64], ['reso', 'Resonance', 71, 64], ['attack', 'Attack', 73, 64], ['decay', 'Decay', 75, 64], ['release', 'Release', 72, 64],
    ['vibRate', 'Vibrato rate', 76, 64], ['vibDepth', 'Vibrato depth', 77, 64], ['vibDelay', 'Vibrato delay', 78, 64], ['portaTime', 'Portamento time', 5, 0],
    ['mod1', 'Modulation', 1, 0], ['expr', 'Expression', 11, 127], ['hold', 'Hold', 64, 0, (v) => (v > 63 ? 'ON' : 'OFF')],
    ['reverb', 'Reverb send', 91, 0], ['delay', 'Chorus / delay send', 93, 0],
  ];
  const channels = { options: upTo(16).map((i) => [i, String(i + 1)]) };
  /** Scenes are counted in banks of 8, as 1-1 to 16-8. */
  const scenes = { options: [[NOT_KNOWN, 'Not known'], ...upTo(128).map((i) => [i, `${(i >> 3) + 1}-${(i & 7) + 1}`])] };
  const clips = { options: [[NOT_KNOWN, 'Not known'], ...upTo(CLIPS).map((i) => [i, `Clip ${two(i + 1)}`])] };
  const LIST = { control: 'list', generator: false };
  const T = table([
    ['scene', 'Scene', 'Scenes', scenes, NOT_KNOWN, 'Selects a stored scene.', { min: NOT_KNOWN, section: 'scenes', ...LIST }],
    ['sceneCh', 'Control Channel', 'Scenes', channels, 15, `The channel "Control Channel" of the ${UNIT}. It must not be the one of a track.`, { section: 'scenes', ...LIST }],
    ['scatter', 'Scatter pad', 'Scenes', { options: upTo(17).map((i) => [i, i ? `Pad ${i}` : 'Off']) }, 0, 'Holds one of the 16 Scatter pads, until Off or another pad is selected. Notes 60 to 75 on the Control Channel.', { section: 'scenes', ...LIST }],
    ...upTo(TRACKS).flatMap((t) => [
      [`t${t}_channel`, 'MIDI channel', G(t), channels, t, `The channel of this track on the ${UNIT}. Get reads it.`, { section: `t${t + 1}`, ...LIST }],
      [`t${t}_clip`, 'Clip', G(t), clips, NOT_KNOWN, 'Selects a clip of the track.', { min: NOT_KNOWN, section: `t${t + 1}`, ...LIST }],
      ...CONTROLS.map(([key, label, cc, first, format]) => [`t${t}_${key}`, label, G(t), 127, first, `Controller ${cc}`, { cc, section: `t${t + 1}`, ...(format ? { format } : {}), generator: false }]),
    ]),
  ]);
  const P = (k) => T.by.get(k);
  const trackOf = (p) => { const m = /^t(\d)_(.*)$/.exec(p.key); return m && { t: Number(m[1]), key: m[2] }; };
  const FIRST = T.init();
  const channelOf = (ctx, t) => readParam(ctx?.data?.global ?? FIRST, P(`t${t}_channel`)) & 15;
  const channelAt = (ctx, target) => channelOf(ctx, target.bank === 0 ? target.i : target.bank - 1);
  const tracksObject = {
    key: 'global', page: 'Tracks', icon: '☰', label: 'Tracks', cols: 3, size: T.size, params: T.params, init: () => T.init(), name: () => '', mainlib: false, generator: false, autoLoad: false,
    sections: [{ key: 'parts', label: 'All tracks' }, { key: 'scenes', label: 'Scenes' }, ...upTo(TRACKS).map((t) => ({ key: `t${t + 1}`, label: G(t) }))],
    multi: {
      tab: 'parts', label: 'Tracks', count: TRACKS, section: (i) => `t${i + 1}`, partLabel: G,
      columns: [{ label: 'Channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Clip', params: ['Clip'] }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }],
      note: 'Notes on a track\'s channel play it.',
    },
    note: `Goes out as controllers and program changes. The ${UNIT} sends its knobs only: a control here shows what was last moved, not what the project holds. Get reads the MIDI channels.`,
    /** The tracks' MIDI channels. They are changed on the unit only: writing its system settings has not been tried by anybody. */
    fetch: async (api) => {
      const n = SYSTEM.channels + TRACKS, d = await ask(api.g.client, api.ctx.deviceId, 0, n);
      const list = Array.from(d.subarray ? d.subarray(SYSTEM.channels, n) : d.slice(SYSTEM.channels, n));
      if (d[SYSTEM.id] < 0x10 || d[SYSTEM.id] > 0x1f || list.some((c) => c > 15)) throw new Error('The answer has no MIDI channels where they were expected. Set the channels here by hand.');
      const out = Uint8Array.from(api.data?.length === T.size ? api.data : T.init());
      list.forEach((c, t) => writeParam(out, P(`t${t}_channel`), c));
      return out;
    },
    sendParam(p, _v, d) {
      const v = readParam(d, p), x = trackOf(p);
      if (p.key === 'scene') return v < 0 ? [] : [[0xc0 | readParam(d, P('sceneCh')), v]];
      if (p.key === 'scatter') { const c = readParam(d, P('sceneCh')); return [...upTo(16).filter((i) => i !== v - 1).map((i) => [0x80 | c, SCATTER + i, 0]), ...(v ? [[0x90 | c, SCATTER + v - 1, 127]] : [])]; }
      if (!x || x.key === 'channel') return [];
      const ch = readParam(d, P(`t${x.t}_channel`));
      return x.key === 'clip' ? (v < 0 ? [] : [[0xc0 | ch, v]]) : [[0xb0 | ch, p.cc, v]];
    },
    receive(raw, d) {
      const kind = raw[0] & 0xf0, ch = raw[0] & 15; let out = null;
      const put = (p, v) => { if (p && v <= p.max && readParam(out ?? d, p) !== v) writeParam((out ??= Uint8Array.from(d)), p, v); };
      for (const t of upTo(TRACKS)) {
        if (readParam(d, P(`t${t}_channel`)) !== ch) continue;
        if (kind === 0xc0) put(P(`t${t}_clip`), raw[1]);
        if (kind === 0xb0) put(T.params.find((p) => p.cc === raw[1] && trackOf(p)?.t === t), raw[2]);
      }
      if (kind === 0xc0 && readParam(d, P('sceneCh')) === ch) put(P('scene'), raw[1]);
      return out;
    },
    actions: transport(UNIT),
  };

  // ------------------------------------------------------------------ pages
  const toneObject = soundObject('tone', { key: 'tone', page: 'Tone', icon: '◆', label: 'Tone' });
  const tonePage = withPanel(toneObject, {
    Z, base: () => slotAddress('tone', toneObject._target.bank, toneObject._target.i),
    audition: (ctx) => {
      const { bank, i } = toneObject._target, channel = channelAt(ctx, toneObject._target);
      return bank === 0 ? { channel, title: `Plays a note on track ${i + 1}` } : { channel, program: i, title: 'Selects this clip on its track and plays a note' };
    },
  });
  const kitPage = soundObject('kit', { key: 'kit', page: 'Drum kit', icon: '▦', label: 'Drum kit' });

  // ------------------------------------------------------------------ complete dump: a step for each sound
  const everySlot = (kind) => banks.flatMap(([b]) => upTo(countOf(b)).map((i) => ({ kind, bank: b, i })));
  const isData = (raw) => !!parseDt1(raw, MODEL)?.ok;
  const requests = ['tone', 'kit'].flatMap((kind) => everySlot(kind).map(({ bank, i }) => {
    const L = Z[kind], base = slotAddress(kind, bank, i), list = piecesOf(L), group = `${bank === 0 ? 'Track' : 'Clip'} ${WORD[kind]}s`;
    return {
      label: `${bank === 0 ? '' : kind === 'tone' ? 'Tone: ' : 'Drum kit: '}${slotName(kind, bank, i)}`, seconds: kind === 'tone' ? 3 : 11, entry: group, group, ...(bank === 0 ? {} : { optional: group }),
      bytes: (ctx) => list.map((x) => rq1(MODEL, ctx.deviceId, intToAddr(base + x.addr), x.n)), accept: isData, expect: list.length, timeout: 3000, quiet: 1200, retry: 1, slot: { kind, base },
    };
  }));
  /** The answers have damaged addresses: each sound is put together in the order asked for, and read again when one is missing. Kept is what can be sent back. */
  async function afterFullDump({ ctx, client, results }) {
    const bad = [];
    for (const r of results) {
      if (!r.step?.slot || !r.count) continue;
      const { kind, base } = r.step.slot, L = Z[kind], list = piecesOf(L), parts = list.map((x, k) => (r.messages[k] ? answer(r.messages[k], base + x.addr, x.n) : null));
      let data = null;
      if (r.messages.length === list.length && parts.every(Boolean)) { data = new Uint8Array(L.size); list.forEach((x, k) => data.set(parts[k], x.off)); } else {
        try { data = await Z.read(client, ctx.deviceId, L, base); } catch (err) { if (err.cancelled) throw err; }
      }
      r.messages = data ? Z.write(ctx.deviceId, L, base, data).map((m) => Uint8Array.from(m)) : [];
      r.count = r.messages.length;
      if (!data) bad.push(r.label);
    }
    if (bad.length) throw new Error(`Not complete after 3 more tries: ${bad.join(', ')}. The rest is saved.`);
  }
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      if (!p?.ok) continue;
      const o = owner(addrToInt(p.addr)), key = o ? `${o.kind}${o.bank}:${o.i}` : 'other';
      if (!items.has(key)) items.set(key, { key, o, msgs: [] });
      items.get(key).msgs.push(m);
    }
    return [...items.values()].map(({ key, o, msgs: list }) => {
      if (!o) return { key, label: 'Other data', object: null, name: '', msgs: list };
      const r = Z.fromSyx(Z[o.kind], list, (a) => (owner(a)?.base === o.base ? o.base : null)), label = slotName(o.kind, o.bank, o.i);
      return r?.complete ? { key, label, object: o.kind, name: nameOf(r.data), data: r.data, msgs: list } : { key, label: `${label} (incomplete)`, object: null, name: '', msgs: list };
    });
  }

  // ------------------------------------------------------------------ messages in words
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((x, i) => raw[3 + i] === x);
  const placeText = (a) => { const o = owner(a); return o ? `${WORD[o.kind]} of ${slotName(o.kind, o.bank, o.i).replace(` ${WORD[o.kind]}`, '')}` : a < BB ? 'system' : 'other data'; };
  function describe(raw) {
    if (!isOwn(raw)) return null;
    if (raw[7] === 0x11) return `${UNIT}: data request, ${placeText(addrToInt(Array.from(raw.slice(8, 12))))}`;
    const p = parseDt1(raw, MODEL);
    if (!p) return null;
    const answered = p.addr[0] > 0 && p.addr[0] < 0x10; // 30 to 35 come back as 06
    return `${UNIT}: ${answered ? 'answer' : placeText(addrToInt(p.addr))}, ${p.data.length} bytes${p.ok ? '' : ' (wrong checksum)'}`;
  }

  // ------------------------------------------------------------------ simulator
  function simulate() {
    const S = zencoreSim(Z, { identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x41, cfg.model, 3, 0, 0, 0, 1, 0, 0, 0xf7] });
    const drums = ['TR-909 Kick 1aP', 'TR-909 Snr 1a P', 'TR-909 Clap 1 PS', 'TR-909 ClHH 1', 'TR-909 OpHH'].map(instByName);
    for (const kind of ['tone', 'kit']) for (const { bank, i } of everySlot(kind)) {
      const t = bank === 0 ? i : bank - 1, d = Z[kind].init();
      setName(d, kind === 'kit' ? (t === 0 ? (bank ? `Demo Kit ${two(i + 1)}` : 'Demo Kit') : 'INIT KIT') : t === 0 ? 'INIT TONE' : bank ? `Demo ${t + 1}-${two(i + 1)}` : `Demo track ${t + 1}`);
      if (kind === 'kit' && t === 0) [36, 38, 39, 42, 46].forEach((note, k) => { if (drums[k] !== null) Z.kit.byKey.get(`k${note}_inst`).set(d, drums[k]); });
      S.addObject(Z[kind], slotAddress(kind, bank, i), d);
    }
    const system = new Uint8Array(70);
    system.set([0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0x10, ...upTo(AREA_TRACKS)]);
    S.add(0, system);
    const plain = S.handle;
    // as the units do: messages of 64 bytes, the address of each written wrongly
    S.handle = (m) => plain(m).flatMap((x) => {
      const p = parseDt1(x, MODEL);
      if (!p?.ok) return [x];
      const a = addrToInt(p.addr);
      return upTo(Math.ceil(p.data.length / PIECE)).map((k) => Uint8Array.from(dt1(MODEL, 0x10, written(a + k * PIECE), Array.from(p.data.slice(k * PIECE, (k + 1) * PIECE)))));
    });
    return S;
  }

  const samples = mcSamplesPage(cfg);
  const def = {
    credits: 'Checked against MIDI tests and file format notes published by Locriana (mcpoker, mctools_basic) and enorrmann (roland-file-formats). Thanks to both.',
    coverage: `Edits the ZEN-Core tones and drum kits of the loaded project: the sound of each track and of each clip. Selects scenes and clips, and moves the tracks' levels and knobs by controllers. Reads and writes tone files (.svz) and samples for the SD card. Built from documents and other people's tests: not checked on a unit. Clips, scenes and effects of a project cannot be read.`,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 30,
    identity: (raw) => raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && raw[6] === cfg.model && raw[7] === 3,
    describe, recognise: isData, isOwn, isRequest: (raw) => isOwn(raw) && raw[7] === 0x11,
    simulate, requests, fullDump: requests.map((r) => r.label), afterFullDump, libraryItems, readFile: F.readFile,
    unitSetup: cfg.unitSetup,
    pages: [zencoreBanksPage({ Z, F, object: 'tone', model: UNIT, places: { read: (api, bank, i) => Z.read(api.g.client, api.ctx.deviceId, Z.tone, slotAddress('tone', bank, i)) } }), samples],
    objects: [tonePage, kitPage, tracksObject],
  };
  return { def, _test: { Z, F, TR, V, MODEL, ask, answer, requests, slotName, T, everySlot } };
}
