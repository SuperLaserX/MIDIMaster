// Yamaha EX5 / EX5R / EX7 (catalog id yamaha-ex5): stages 1-5 of the editor (stage 4: drum voices, yamaha-ex-drum.js;
// performances with their MIDI channels page, yamaha-ex-perf.js). The normal voice (AWM elements, the VL
// element of a VL voice; the common block of every voice type) read, edited live, sent and stored; the VL element
// data (VL edit buffer, 16 user VL voices: yamaha-ex-vl.js over the reusable yamaha-vl.js); with the value texts of the EX5's own
// screens (yamaha-ex-texts.js); the voice banks Int1 / Int2 (stored through the EX5's own STORE by remote keys: panelStore,
// stage 6) and Pre1 / Pre2 (read only); pacing by def.gapAfter (PACE); a dump sent back from the Branch Library stores
// its Internal voices through the same STORE (def.rewriteOnSend, stage 7). docs/devices/yamaha-ex5.md,
// docs/devices/yamaha-ex5-handoff.md (the stage plan).
// The family layer: yamaha-ex-sysex.js (messages, packing), yamaha-ex-voice.js (voice codec, INIT VOICE),
// yamaha-ex-common.js (common parameters), yamaha-ex-awm.js (element parameters), yamaha-ex-translate.js.

import { exRequest, exParam, exBulk, exRemoteKey, parseExBulk, parseExParam, isExRequest, unpack7, pack7, EX_ID, VL_ID, YAMAHA } from './yamaha-ex-sysex.js';
import { COMMON, ELEMENT, ELEMENTS, VOICE_SIZE, initVoice, voiceFromBulk, voiceToBulk, voiceName, setVoiceName, voiceType, isDrum, VOICE_TYPES } from './yamaha-ex-voice.js';
import { commonParams, CATEGORY_IDS, commonLayout, commonGroupInfo } from './yamaha-ex-common.js';
import { elementParams } from './yamaha-ex-awm.js';
import { toCommon, fromCommon } from './yamaha-ex-translate.js';
import { vlObj, isVlBulk, decodeVl } from './yamaha-ex-vl.js';
import { vlName } from './yamaha-vl.js';
import { KEYS, DRUM_SIZE, KEY_COUNT, drumKeyParams, drumCommonParams, initDrum, drumFromBulk, drumToBulk, isDrumData } from './yamaha-ex-drum.js';
import { drumToCommon, drumFromCommon, perfToCommon, perfFromCommon } from './yamaha-ex-translate.js';
import { PERF_SIZE, PERF_COMMON_SIZE, PART_SIZE, PARTS, partBase, initPerf, perfCommonParams, perfPartParams, perfPcValue, clearEditFlags } from './yamaha-ex-perf.js';

const dev = (ctx) => (ctx?.deviceId ?? 0) & 0x0f;
// voice banks: [bank select LSB, label, bulk bank number b (5b 00 nn)]
export const BANKS = [[2, 'Internal 1', 3], [3, 'Internal 2', 4], [0, 'Preset 1', 1], [1, 'Preset 2', 2]];
const bankNo = (lsb) => BANKS.find(([l]) => l === lsb)[2];

/** The voice edit buffer bulk (40 00 00), or a voice of a bank (5b 00 nn). */
const isVoiceBulk = (raw, addr) => { const b = parseExBulk(raw); return !!b && b.id === EX_ID && (addr ? b.addr.every((x, i) => x === addr[i]) : (b.addr[0] === 0x40 || (b.addr[0] >= 0x51 && b.addr[0] <= 0x54))); };

function decodeVoice(raw, base) {
  const b = parseExBulk(raw);
  if (!b?.ok) throw new Error('The voice arrived damaged (checksum).');
  const d = voiceFromBulk(unpack7(b.raw), base);
  if (!d) throw new Error('This is a drum voice: open it on the Drum voice page.');
  return d;
}

function decodeDrum(raw, base) {
  const b = parseExBulk(raw);
  if (!b?.ok) throw new Error('The drum voice arrived damaged (checksum).');
  const d = drumFromBulk(unpack7(b.raw), base);
  if (!d) throw new Error('This is not a drum voice: open it on the Voice page.');
  return d;
}

// a drum voice bulk is up to 19.6 KB (6 s at MIDI speed): requests wait for the whole message
async function requestLong(api, bytes, match, decode, timeout = 9000) {
  const reply = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout });
  return decode(reply.raw ?? reply, api.ctx);
}
/**
 * The name as one text box (generic/namefield.js): characters 32-126, as the EX5 keeps them (its receiver clamps names
 * to 20h-7Eh), each changed character sent as a parameter change to the edit buffer address `addr(i)` (what Rename
 * used to send for every character). It replaces the Name card's character parameters.
 */
function exNameField(length, get, set, addr, id = EX_ID, bytes = 2) {
  return {
    length, get, set, group: 'Name', help: 'Printable ASCII',
    send: (d, ctx, before) => Array.from({ length }, (_, i) => i).filter((i) => d[i] !== before?.[i]).map((i) => exParam(dev(ctx), id, addr(i), d[i], bytes)),
  };
}

/** Bank select MSB 63 / LSB + program change: selects voice i of a bank in Voice mode. */
const voiceRecall = (bank, i, ctx) => [[0xb0 | (ctx?.channel ?? 0), 0, 63], [0xb0 | (ctx?.channel ?? 0), 32, bank], [0xc0 | (ctx?.channel ?? 0), i]];

/**
 * Play on the voice and drum voice slots. The program change selects the slot, but only in Voice mode with
 * UTILITY > MIDI receive program change on; otherwise the EX5 ignores it without a word (the user, 2026-12-02: no
 * channel took one, measured). So the voice edit buffer is read back after it: when it is not the slot's voice, the
 * voice goes to the edit buffer by SysEx instead, as Send to edit buffer does, and a note says why (once a session).
 */
let playNoted = false;
async function playVoice(api, bank, i) {
  const ctx = api.ctx;
  const read = (addr) => requestLong(api, exRequest(dev(ctx), EX_ID, addr), (raw) => isVoiceBulk(raw, addr), (raw) => unpack7(parseExBulk(raw).raw));
  api.send(voiceRecall(bank, i, ctx)); // the program change gets PACE.program before the next message (gapAfter)
  const now = await read([0x40, 0, 0]);
  const slot = await read([0x50 + bankNo(bank), 0, i]);
  if (voiceName(now) === voiceName(slot)) return; // the program change was taken
  const drum = isDrumData(slot);
  const msgs = drum ? drumSendMsgs(ctx, drumFromBulk(slot)) : [voiceMsgFor(ctx, voiceFromBulk(slot))];
  await api.send(msgs);
  if (!playNoted) {
    playNoted = true;
    api.toast(`The EX5 ignored the program change, so "${voiceName(slot)}" was sent to its edit buffer instead. For Play to select the slot itself, put the EX5 in Voice mode with UTILITY > MIDI receive program change on (channel ${(ctx?.channel ?? 0) + 1}).`, 'warn', 12000);
  }
}

/** The name of any voice of a bank (normal or drum), for the slot lists. */
const fetchVoiceName = (api, bank, i) => {
  const addr = [0x50 + bankNo(bank), 0, i];
  return requestLong(api, exRequest(dev(api.ctx), EX_ID, addr), (raw) => isVoiceBulk(raw, addr), (raw) => {
    const u = unpack7(parseExBulk(raw).raw);
    return `${voiceName(u)}${isDrumData(u) ? ' (drum)' : ''}`;
  });
};

const params = [...commonParams(), ...Array.from({ length: ELEMENTS }, (_, e) => elementParams(e)).flat()];

/** The parameter change for p (a common value: 2 data bytes; an element value: 3). */
function paramMsg(p, v, ctx) {
  if (!p.pc) return null;
  return exParam(dev(ctx), EX_ID, p.pc.addr, p.pc.value ? p.pc.value(v) : v, p.pc.bytes);
}

const voiceObj = {
  key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: VOICE_SIZE,
  init: initVoice,
  params,
  // the control sets (VC1-16) and knob scenes in labelled rows, with a summary of what each does (yamaha-ex-common.js)
  layout: commonLayout(params),
  groupInfo: commonGroupInfo(params),
  sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: ELEMENTS }, (_, e) => ({ key: `el${e + 1}`, label: `Element ${e + 1}` }))],
  warning: (ctx) => {
    const d = ctx?.data?.voice;
    if (d && voiceType(d) === 1) return 'This is a VL voice (EX5 and EX5R only): element 1 is its VL element (the VL wave it plays is edited on the VL page). The EX5 takes voice changes in Voice mode only.';
    if (d && voiceType(d) >= 3 && voiceType(d) <= 5) {
      const two = voiceType(d) === 4 && (d[14] & 2) && (d[COMMON + ELEMENT] & 7) === 2;
      return `This is an ${VOICE_TYPES[voiceType(d)]} voice${voiceType(d) === 3 ? '' : ' (EX5 and EX5R only)'}: element 1${two ? ' and element 2 are its AN elements' : ' is its AN element'}${voiceType(d) === 5 ? ', the FDSP settings are on the Common page' : ''}. The EX5 takes voice changes in Voice mode only.`;
    }
    if (d && voiceType(d) === 2) return 'This is an FDSP voice: the FDSP type and its settings are on the Common page. The EX5 takes voice changes in Voice mode only.';
    return 'The EX5 takes voice changes in Voice mode only.';
  },
  name: voiceName,
  setName: (d, n) => setVoiceName(d, n),
  category: (d) => CATEGORY_IDS[d[12] & 0x7f] || null,
  request: (ctx) => exRequest(dev(ctx), EX_ID, [0x40, 0, 0]),
  match: (raw) => isVoiceBulk(raw, [0x40, 0, 0]),
  decode: (raw, ctx) => decodeVoice(raw, ctx?.data?.voice),
  sendParam: (p, v, d, ctx) => {
    // the element switches and the voice type are not taken as parameter changes: the whole voice
    if (p.whole) return voiceMsgFor(ctx, d);
    // a 16-bit effect value: high then low (the high address also rewrites the low byte)
    if (p.hl !== undefined) return [paramMsg(p, d[p.offset], ctx), exParam(dev(ctx), EX_ID, p.pcL.addr, d[p.offset + 1], 2)];
    // a switch of a controller assign byte: the parameter change carries the whole byte
    if (p.byteSend) return exParam(dev(ctx), EX_ID, p.pc.addr, d[p.offset], 2);
    return paramMsg(p, v, ctx);
  },
  sendAll: { label: 'Send to edit buffer', title: 'Send the voice to the EX5 voice edit buffer (Voice mode)', build: (d, ctx) => voiceMsgFor(ctx, d) },
  receive: (raw, d, ctx) => {
    if (isVoiceBulk(raw, [0x40, 0, 0])) { try { return decodeVoice(raw, d); } catch { return null; } }
    const pc = parseExParam(raw);
    if (!pc || pc.id !== EX_ID || pc.dev !== dev(ctx)) return null;
    const same = (a) => a && a.addr.every((x, i) => x === pc.addr[i]);
    const lo = params.find((x) => same(x.pcL));
    if (lo) { const n = Uint8Array.from(d); n[lo.offset + 1] = pc.value & 0xff; return n; }
    const sw = params.find((x) => x.byteSend && same(x.pc));
    if (sw) { const n = Uint8Array.from(d); n[sw.offset] = pc.value & 0xff; return n; }
    // a VL / AN element (element type 1 / 2 in its byte 0): its engine view (the same addresses, its own fields)
    const slot = pc.addr[0] >= 0x60 ? pc.addr[1] : -1;
    const eng = slot >= 0 && slot < ELEMENTS ? ({ 1: 'vl', 2: 'an' })[d[COMMON + slot * ELEMENT] & 7] : undefined;
    const p = params.find((x) => same(x.pc) && x.engine === eng) ?? params.find((x) => same(x.pc));
    if (!p) return null;
    const n = Uint8Array.from(d);
    if ((p.size || 1) === 2) { n[p.offset] = (pc.value >> 8) & 0xff; n[p.offset + 1] = pc.value & 0xff; return n; }
    writeField(n, p, p.pc.unvalue ? p.pc.unvalue(pc.value) : pc.value);
    return n;
  },
  toSyx: (d, ctx) => [voiceMsgFor(ctx, d)],
  fromSyx: (msgs) => { const m = msgs.find((r) => isVoiceBulk(r)); return m ? decodeVoice(m) : null; },
  actions: [
    { label: 'Init', title: 'INIT VOICE of the EX5 (from its firmware)', run: (api) => api.setData(initVoice()) },
  ],
  nameField: exNameField(12, voiceName, setVoiceName, (i) => [0x40, 0, i]),
  slots: {
    label: 'Voices', banks: BANKS.map(([l, label]) => [l, label]), count: 128,
    slotLabel: (bank, i) => `${BANKS.find(([l]) => l === bank)[1].replace('Internal ', 'I').replace('Preset ', 'P')}-${String(i + 1).padStart(3, '0')}`,
    namesOnOpen: true,
    name: voiceName,
    fetch: async (api, bank, i) => {
      const addr = [0x50 + bankNo(bank), 0, i];
      return requestLong(api, exRequest(dev(api.ctx), EX_ID, addr), (raw) => isVoiceBulk(raw, addr), (raw) => decodeVoice(raw));
    },
    fetchName: fetchVoiceName,
    recall: voiceRecall,
    play: playVoice, // the program change, checked; the voice by SysEx when the EX5 ignores it
    writable: (bank) => bank === 2 || bank === 3,
    // through the EX5's own STORE (panelStore), which allocates the voice's elements: a bulk to 5b 00 nn keeps the
    // slot's old element count (stage 6: a 4-element voice over a 3-element one lost its 4th element)
    store: (bank, i, ctx, d) => panelStore(ctx, bank, i, [voiceMsgFor(ctx, d)]),
    note: () => 'Play selects the voice (bank select MSB 63, LSB, program change on the voice channel; Voice mode, UTILITY MIDI receive program change on). If the EX5 ignores it, Play sends the voice to the edit buffer instead. Store writes Internal 1 / 2 only (the presets are read only): it selects the slot on the EX5 by a program change (the EX5 must receive them on the voice channel), sends the voice and presses STORE and YES there. Drum voices (marked drum) open on the Drum voice page.',
  },
  toCommon: (d) => toCommon(d),
  fromCommon: (c, base) => fromCommon(c, base),
};


// ---------------------------------------------------------------- performances (yamaha-ex-perf.js)
const perfParams = [...perfCommonParams(), ...Array.from({ length: PARTS }, (_, p) => perfPartParams(p)).flat()];
const perfPart = (p) => [0x30 + p, 0, 0];
const perfCommonMsg = (ctx, d) => exBulk(dev(ctx), EX_ID, [0x10, 0, 0], pack7(d.subarray(0, PERF_COMMON_SIZE)));
const perfPartMsg = (ctx, d, p) => exBulk(dev(ctx), EX_ID, perfPart(p), pack7(d.subarray(partBase(p), partBase(p) + PART_SIZE)));
const perfEditMsgs = (ctx, d) => [perfCommonMsg(ctx, d), ...Array.from({ length: PARTS }, (_, p) => perfPartMsg(ctx, d, p))];
const perfMemMsg = (ctx, d, i) => exBulk(dev(ctx), EX_ID, [0x11, 0, i], pack7(d.subarray(0, PERF_SIZE)));
const isPerfBulk = (raw, addr) => { const b = parseExBulk(raw); return !!b && b.id === EX_ID && b.addr.every((x, i) => x === addr[i]); };
function decodePerfMem(raw) {
  const b = parseExBulk(raw);
  if (!b?.ok) throw new Error('The performance arrived damaged (checksum).');
  const u = unpack7(b.raw);
  if (u.length < PERF_SIZE) throw new Error('The performance arrived short.');
  return Uint8Array.from(u.subarray(0, PERF_SIZE));
}
/**
 * Play on the performance slots: bank select 63 / 64 and the program change (Performance mode, receive program change
 * on), checked by the name in the performance edit buffer; when the EX5 ignored it, the performance goes to the edit
 * buffer by SysEx (its 17 blocks, as Send to edit buffer), with a note once a session (as playVoice).
 */
let perfPlayNoted = false;
async function playPerf(api, bank, i) {
  const ctx = api.ctx;
  api.send([[0xb0 | (ctx?.channel ?? 0), 0, 63], [0xb0 | (ctx?.channel ?? 0), 32, 64], [0xc0 | (ctx?.channel ?? 0), i]]);
  const common = await api.request(exRequest(dev(ctx), EX_ID, [0x10, 0, 0]), (raw) => isPerfBulk(raw, [0x10, 0, 0]), (raw) => unpack7(parseExBulk(raw).raw));
  const d = await api.request(exRequest(dev(ctx), EX_ID, [0x11, 0, i]), (raw) => isPerfBulk(raw, [0x11, 0, i]), (raw) => decodePerfMem(raw));
  if (perfName(Uint8Array.from(common)) === perfName(d)) return; // the program change was taken
  await api.send(perfEditMsgs(ctx, d));
  if (!perfPlayNoted) {
    perfPlayNoted = true;
    api.toast(`The EX5 ignored the program change, so "${perfName(d)}" was sent to its performance edit buffer instead. For Play to select the memory itself, put the EX5 in Performance mode with UTILITY > MIDI receive program change on (channel ${(ctx?.channel ?? 0) + 1}).`, 'warn', 12000);
  }
}

/** Read the performance edit buffer: the common block and the 16 parts (17 requests). */
async function fetchPerfEdit(api) {
  const d = new Uint8Array(PERF_SIZE);
  const part = async (addr, at, size) => {
    const u = await api.request(exRequest(dev(api.ctx), EX_ID, addr), (raw) => isPerfBulk(raw, addr), (raw) => { const b = parseExBulk(raw); if (!b.ok) throw new Error('A performance block arrived damaged (checksum).'); return unpack7(b.raw); });
    d.set(u.subarray(0, size), at);
  };
  await part([0x10, 0, 0], 0, PERF_COMMON_SIZE);
  for (let p = 0; p < PARTS; p++) await part(perfPart(p), partBase(p), PART_SIZE);
  return clearEditFlags(d);
}
const perfName = (d) => String.fromCharCode(...Array.from(d.subarray(0, 12), (c) => ((c & 0x7f) < 32 ? 32 : c & 0x7f))).trimEnd();
const setPerfName = (d, n) => { const s = String(n ?? ''); for (let i = 0; i < 12; i++) { const c = s.charCodeAt(i); d[i] = c >= 32 && c <= 126 ? c : 32; } return d; };
const partParam = (i, n) => perfParams.find((x) => x.key === `p${i}_${n.toString(16).padStart(2, '0')}`);

const perfObj = {
  key: 'perf', page: 'Performance', icon: '▦', label: 'Performance', size: PERF_SIZE,
  init: () => initPerf(),
  params: perfParams,
  sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: PARTS }, (_, p) => ({ key: `p${p}`, label: `Part ${p + 1}` }))],
  sectionLabel: 'Part',
  warning: 'The EX5 takes performance changes in Performance mode only (press PERFORMANCE on the EX5).',
  name: perfName,
  setName: (d, n) => setPerfName(d, n),
  fetch: (api) => fetchPerfEdit(api),
  sendParam: (p, v, d, ctx) => {
    // the part's control sets: no parameter change acts on them (measured), the part goes whole
    if (p.partBulk !== undefined) return perfPartMsg(ctx, d, p.partBulk);
    if (p.bulkAbove !== undefined && v > p.bulkAbove) return perfCommonMsg(ctx, d);
    if (!p.pc) return perfEditMsgs(ctx, d);
    if (p.hl !== undefined) return [exParam(dev(ctx), EX_ID, p.pc.addr, d[p.offset], 2), exParam(dev(ctx), EX_ID, p.pcL.addr, d[p.offset + 1], 2)];
    return exParam(dev(ctx), EX_ID, p.pc.addr, perfPcValue(p, v, d), 2);
  },
  sendAll: { label: 'Send to edit buffer', title: 'Send the performance to the EX5 performance edit buffer (Performance mode)', build: (d, ctx) => perfEditMsgs(ctx, d) },
  receive: (raw, d, ctx) => {
    const b = parseExBulk(raw);
    if (b?.ok && b.id === EX_ID && (b.addr[0] === 0x10 || (b.addr[0] >= 0x30 && b.addr[0] <= 0x3f)) && b.addr[1] === 0 && b.addr[2] === 0) {
      const n = Uint8Array.from(d);
      const u = unpack7(b.raw);
      const at = b.addr[0] === 0x10 ? 0 : partBase(b.addr[0] - 0x30);
      n.set(u.subarray(0, b.addr[0] === 0x10 ? PERF_COMMON_SIZE : PART_SIZE), at);
      n[at + 11] &= 0x7f; n[at + 12] &= 0x7f; // the edit buffer flags (clearEditFlags)
      return n;
    }
    const pc = parseExParam(raw);
    if (!pc || pc.id !== EX_ID || pc.dev !== dev(ctx)) return null;
    const same = (a) => a && a.addr.every((x, i) => x === pc.addr[i]);
    const lo = perfParams.find((x) => same(x.pcL));
    if (lo) { const n = Uint8Array.from(d); n[lo.offset + 1] = pc.value & 0xff; return n; }
    const hits = perfParams.filter((x) => same(x.pc));
    if (!hits.length) return null;
    const n = Uint8Array.from(d);
    if (hits[0].byteSend) { n[hits[0].offset] = (n[hits[0].offset] & ~(hits[0].byteMask ?? 0xff)) | (pc.value & (hits[0].byteMask ?? 0xff)); return n; }
    const p = hits[0];
    if ((p.size || 1) === 2) { n[p.offset] = (pc.value >> 8) & 0xff; n[p.offset + 1] = pc.value & 0xff; return n; }
    writeField(n, p, pc.value);
    return n;
  },
  toSyx: (d, ctx) => perfEditMsgs(ctx, d),
  fromSyx: (msgs) => {
    const m = msgs.find((r) => { const b = parseExBulk(r); return b?.id === EX_ID && b.addr[0] === 0x11; });
    if (m) return decodePerfMem(m);
    const d = initPerf();
    let any = false;
    for (const r of msgs) { const n = perfObj.receive(r, d, { deviceId: parseExBulk(r)?.dev ?? 0 }); if (n) { d.set(n); any = true; } }
    return any ? d : null;
  },
  nameField: exNameField(12, perfName, setPerfName, (i) => [0x10, 0, i]),
  slots: {
    label: 'Performances', banks: [[0, 'Performance']], count: 128,
    slotLabel: (bank, i) => `PF-${String(i + 1).padStart(3, '0')}`,
    namesOnOpen: true,
    name: perfName,
    fetch: (api, bank, i) => api.request(exRequest(dev(api.ctx), EX_ID, [0x11, 0, i]), (raw) => isPerfBulk(raw, [0x11, 0, i]), (raw) => decodePerfMem(raw)),
    // measured: bank select MSB 63 / LSB 64 and the program change select performance i + 1 in Performance mode (the
    // EX5 sends the same on entering Performance mode)
    recall: (bank, i, ctx) => [[0xb0 | (ctx?.channel ?? 0), 0, 63], [0xb0 | (ctx?.channel ?? 0), 32, 64], [0xc0 | (ctx?.channel ?? 0), i]],
    play: playPerf, // the program change, checked; the performance by SysEx when the EX5 ignores it
    writable: () => true,
    store: (bank, i, ctx, d) => [perfMemMsg(ctx, d, i)],
    note: () => 'Play selects the performance (bank select 63 / 64 and a program change; Performance mode, receive program change on). If the EX5 ignores it, Play sends the performance to the edit buffer instead. Store writes the performance memory.',
  },
  multi: {
    page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`,
    partLabel: (i) => `Part ${i + 1}`,
    columns: [
      { label: 'Receive', params: [partParam(0, 0x6b).label], role: 'on' },
      { label: 'Channel', params: [partParam(0, 0x6d).label], role: 'channel' },
      { label: 'Voice', params: [partParam(0, 0x00).label, partParam(0, 0x01).label, partParam(0, 0x02).label], role: 'patch' },
      { label: 'Layer', params: [partParam(0, 0x6a).label] },
      { label: 'Volume', params: [partParam(0, 0x07).label] },
      { label: 'Pan', params: [partParam(0, 0x08).label] },
      { label: 'Note limits', params: [partParam(0, 0x6f).label, partParam(0, 0x70).label] },
    ],
    note: 'The EX5 plays these parts in Performance mode. Each change goes to the performance edit buffer; store it to keep it.',
  },
  toCommon: (d) => perfToCommon(d),
  fromCommon: (c, base) => perfFromCommon(c, base),
};

// ---------------------------------------------------------------- drum voices (voice type 6)
// measured (stage 5): a whole drum voice of more than 61 keys sent at full MIDI speed leaves a few bytes of keys 62 on
// as the edit buffer held them. The editor sends the whole voice and then each key from 62 on as an element bulk
// (60 kk 00) once the EX5 has loaded the voice (def.gapAfter below).
export const MAX_KEYS_AT_SPEED = 61;
const drumParams = [...drumCommonParams(), ...Array.from({ length: KEYS }, (_, k) => drumKeyParams(k)).flat()];
const drumMsgFor = (ctx, d, addr = [0x40, 0, 0]) => exBulk(dev(ctx), EX_ID, addr, pack7(drumToBulk(d)));
/** Drum key k (0-127) as an element bulk into the voice edit buffer (Table 12, 60 kk 00; kk = the key slot). */
export const drumKeyMsg = (ctx, d, k) => exBulk(dev(ctx), EX_ID, [0x60, k, 0], pack7(d.subarray(COMMON + k * ELEMENT, COMMON + (k + 1) * ELEMENT)));
/** A drum voice into the voice edit buffer: the whole voice, then keys 62 on as element bulks (kits over 61 keys). */
export function drumSendMsgs(ctx, d) {
  const n = Math.min(KEYS, d[KEY_COUNT]);
  const out = [drumMsgFor(ctx, d)];
  for (let k = MAX_KEYS_AT_SPEED; k < n; k++) out.push(drumKeyMsg(ctx, d, k));
  return out;
}
const isDrumBulk = (raw, addr) => isVoiceBulk(raw, addr) && isDrumData(unpack7(parseExBulk(raw).raw.subarray(0, 80)));

// The EX5's own STORE (remote panel keys, Table 16). A bulk to 5b 00 nn stores without the element allocation the panel
// STORE makes (main ROM 2B7568: frees the slot's elements and allocates one per element / drum key in the 1024-element
// table before it sends the voice to the TG); a drum kit stored that way broke the slot and hung the unit (stage 4).
// The voice STORE page offers the current voice's bank and number (39A6E0: Preset 1 / 2 become Internal 1 / 2), so
// the slot is selected first by bank select + program change, then the voice goes to the edit buffer, then STORE,
// ENTER, INC/YES and EXIT.
export const REMOTE = { ENTER: 0x13, EXIT: 0x14, INC: 0x17, VOICE: 0x20, STORE: 0x27 };
/** The messages of a store through the EX5's own STORE into bank (bank select LSB 2 / 3) voice i of `voiceMsgs`. */
export function panelStore(ctx, bank, i, voiceMsgs) {
  const ch = (ctx?.channel ?? 0) & 15;
  const key = (k) => exRemoteKey(dev(ctx), k);
  return [
    ...key(REMOTE.EXIT), ...key(REMOTE.EXIT), ...key(REMOTE.VOICE),
    [0xb0 | ch, 0, 63], [0xb0 | ch, 32, bank], [0xc0 | ch, i],
    ...voiceMsgs,
    ...key(REMOTE.STORE), ...key(REMOTE.ENTER), ...key(REMOTE.INC), ...key(REMOTE.EXIT),
  ];
}

const drumObj = {
  key: 'drum', page: 'Drum voice', icon: '◉', label: 'Drum voice', size: DRUM_SIZE,
  init: initDrum,
  params: drumParams,
  layout: commonLayout(drumParams),
  groupInfo: commonGroupInfo(drumParams),
  sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: KEYS }, (_, k) => ({ key: `k${k + 1}`, label: `Key ${k + 1}` }))],
  sectionLabel: 'Key',
  emptySection: (section, d) => (section === 'common' ? null : `This drum voice has ${d?.[KEY_COUNT] ?? 0} keys: ${section.replace('k', 'key ')} is not in use (raise Keys on the Common page to add keys).`),
  warning: (ctx) => {
    const n = ctx?.data?.drum?.[KEY_COUNT] ?? 0;
    const base = 'The EX5 takes drum voice changes in Voice mode only, with the drum voice selected.';
    return n > MAX_KEYS_AT_SPEED ? `${base} Kits over ${MAX_KEYS_AT_SPEED} keys go as the whole voice and then keys ${MAX_KEYS_AT_SPEED + 1}-${n} one by one (a few seconds).` : base;
  },
  name: voiceName,
  setName: (d, n) => setVoiceName(d, n),
  category: (d) => CATEGORY_IDS[d[12] & 0x7f] || 'drums',
  fetch: (api) => requestLong(api, exRequest(dev(api.ctx), EX_ID, [0x40, 0, 0]), (raw) => isVoiceBulk(raw, [0x40, 0, 0]), (raw) => decodeDrum(raw, api.g.objectData?.drum)),
  match: (raw) => isVoiceBulk(raw, [0x40, 0, 0]),
  decode: (raw, ctx) => decodeDrum(raw, ctx?.data?.drum),
  sendParam: (p, v, d, ctx) => (p.whole || !p.pc ? drumSendMsgs(ctx, d) : paramMsg(p, v, ctx)),
  sendAll: { label: 'Send to edit buffer', title: 'Send the drum voice to the EX5 voice edit buffer (Voice mode)', build: (d, ctx) => drumSendMsgs(ctx, d) },
  receive: (raw, d, ctx) => {
    if (isDrumBulk(raw, [0x40, 0, 0])) { try { return decodeDrum(raw, d); } catch { return null; } }
    const pc = parseExParam(raw);
    if (!pc || pc.id !== EX_ID || pc.dev !== dev(ctx)) return null;
    const p = drumParams.find((x) => x.pc && !x.readOnly && x.pc.addr.every((y, i) => y === pc.addr[i]));
    if (!p) return null;
    const n = Uint8Array.from(d);
    if ((p.size || 1) === 2) { n[p.offset] = (pc.value >> 8) & 0xff; n[p.offset + 1] = pc.value & 0xff; return n; }
    writeField(n, p, pc.value);
    return n;
  },
  toSyx: (d, ctx) => [drumMsgFor(ctx, d)],
  fromSyx: (msgs) => { const m = msgs.find((r) => isDrumBulk(r)); return m ? decodeDrum(m) : null; },
  actions: [
    { label: 'Init', title: 'INIT VOICE as a drum voice: one key with the drum key initial values of the firmware', run: (api) => api.setData(initDrum()) },
  ],
  nameField: exNameField(12, voiceName, setVoiceName, (i) => [0x40, 0, i]),
  slots: {
    label: 'Voices', banks: BANKS.map(([l, label]) => [l, label]), count: 128,
    slotLabel: (bank, i) => `${BANKS.find(([l]) => l === bank)[1].replace('Internal ', 'I').replace('Preset ', 'P')}-${String(i + 1).padStart(3, '0')}`,
    name: voiceName,
    fetchName: fetchVoiceName,
    fetch: async (api, bank, i) => {
      const addr = [0x50 + bankNo(bank), 0, i];
      return requestLong(api, exRequest(dev(api.ctx), EX_ID, addr), (raw) => isVoiceBulk(raw, addr), (raw) => decodeDrum(raw));
    },
    recall: voiceRecall,
    play: playVoice, // the program change, checked; the voice by SysEx when the EX5 ignores it
    // stored through the EX5's own STORE (panelStore: the slot selected, the kit into the edit buffer, STORE, ENTER,
    // INC/YES by remote keys), which allocates the kit's elements; checked on Internal 1 voice 128 (stage 6). A bulk
    // to 5b 00 nn (what a normal voice used to use) broke the slot and hung the unit in stage 4.
    writable: (bank) => bank === 2 || bank === 3,
    store: (bank, i, ctx, d) => panelStore(ctx, bank, i, drumSendMsgs(ctx, d)),
    note: () => 'Drum voices share the voice banks (factory kits: Preset 2 123-128, Internal 2 126-128). Store selects the slot on the EX5 by a program change (the EX5 must receive them on the voice channel), sends the kit and presses STORE and YES there. The EX5 holds 1024 elements and drum keys in all: with too few free it shows Element memory full and stores nothing.',
  },
  toCommon: (d) => drumToCommon(d),
  fromCommon: (c, base) => drumFromCommon(c, base),
};

// AWM element byte 124 bit 7, above B/C Random Sens (bits 4-6): set in 42 of the 93 four-element factory voices (on
// element 4; a voice selected on the EX5 shows it in the edit buffer). The TG reads only bits 4-6 and 0-2 of that byte
// (TG ROM 23D8DE / 23D87A), but the EX5 STORE of an edit buffer that received it writes 70h, B/C Random Sens 7 (stage
// 8, measured on Int1 001 and 128; a bulk store writes 00h). So a voice goes to the EX5 without it: stored, it then
// holds 00h, the same sound.
export const B124 = 124;
/** d without bit 7 of byte 124 of its AWM elements (element type 0 in element byte 0 bits 0-2). */
export function withoutB124(d) {
  let n = d;
  for (let e = 0; e < ELEMENTS; e++) {
    const at = COMMON + e * ELEMENT;
    if ((d[at] & 7) === 0 && d[at + B124] & 0x80) {
      if (n === d) n = Uint8Array.from(d);
      n[at + B124] &= 0x7f;
    }
  }
  return n;
}

function voiceMsgFor(ctx, d, addr = [0x40, 0, 0]) {
  return exBulk(dev(ctx), EX_ID, addr, pack7(voiceToBulk(withoutB124(d))));
}

function writeField(d, p, v) {
  const mask = ((1 << (p.bits || 8)) - 1) << (p.shift || 0);
  d[p.offset] = (d[p.offset] & ~mask) | ((v << (p.shift || 0)) & mask);
}

/** Head Library: the messages as voices (edit buffer or bank voices), drum voices, performances (memories, or the
 *  edit buffer's common + part blocks as one), VL voices; other messages kept as they are. */
function libraryItems(msgs) {
  const items = [];
  const perfEdit = [];
  msgs.forEach((m, k) => {
    const b = parseExBulk(m);
    if (b?.ok && b.id === EX_ID && isVoiceBulk(m)) {
      const u = unpack7(b.raw);
      const where0 = b.addr[0] === 0x40 ? 'edit buffer' : `${BANKS.find((x) => x[2] === b.addr[0] - 0x50)[1]} ${b.addr[2] + 1}`;
      if (isDrumData(u)) {
        const d = drumFromBulk(u);
        items.push({ key: `d${k}`, label: `Drum voice "${voiceName(d)}" (${where0})`, name: voiceName(d), object: 'drum', data: d, msgs: [m] });
        return;
      }
      const d = voiceFromBulk(u);
      if (d) {
        const where = b.addr[0] === 0x40 ? 'edit buffer' : `${BANKS.find((x) => x[2] === b.addr[0] - 0x50)[1]} ${b.addr[2] + 1}`;
        items.push({ key: `v${k}`, label: `Voice "${voiceName(d)}" (${where})`, name: voiceName(d), object: 'voice', data: d, msgs: [m] });
        return;
      }
    }
    if (b?.ok && b.id === EX_ID && b.addr[0] === 0x11) {
      const d = decodePerfMem(m);
      items.push({ key: `p${k}`, label: `Performance "${perfName(d)}" (PF-${String(b.addr[2] + 1).padStart(3, '0')})`, name: perfName(d), object: 'perf', data: d, msgs: [m] });
      return;
    }
    if (b?.ok && b.id === EX_ID && b.addr[1] === 0 && b.addr[2] === 0 && (b.addr[0] === 0x10 || (b.addr[0] >= 0x30 && b.addr[0] <= 0x3f))) { perfEdit.push(m); return; }
    if (b?.ok && isVlBulk(m)) {
      const d = decodeVl(m);
      const where = b.addr[0] === 0x20 ? 'VL edit buffer' : `VL${257 + b.addr[2]}`;
      items.push({ key: `l${k}`, label: `VL "${vlName(d)}" (${where})`, name: vlName(d), object: 'vl', data: d, msgs: [m] });
      return;
    }
    items.push({ key: `m${k}`, label: `Message ${k + 1}`, name: '', msgs: [m] });
  });
  if (perfEdit.length) {
    const d = clearEditFlags(perfObj.fromSyx(perfEdit));
    items.push({ key: 'pe', label: `Performance "${perfName(d)}" (edit buffer)`, name: perfName(d), object: 'perf', data: d, msgs: perfEdit });
  }
  return items;
}

// ---------------------------------------------------------------- complete dump (Branch Library)
// Every memory the EX5 answers, one request a step (a step ends as soon as its reply is in): the 128 performances,
// Internal 1 / 2 (normal and drum voices), the 16 user VL voices; the preset banks and the edit buffers optional.
// Measured reply times: a performance 0.8 s, a voice 0.1-0.3 s (a drum kit up to 5 s), a VL voice 0.45 s.
// entry: the Branch Library entry (one per bank: the 128 voices of Internal 1 together, not one entry per voice)
const dumpStep = (label, id, addr, group, seconds, timeout, optional, entry = group) => ({
  label, group, entry, seconds, timeout, quiet: 1500, expect: 1, ...(optional ? { optional: true } : {}),
  bytes: (ctx) => exRequest(dev(ctx), id, addr),
  accept: (raw) => { const b = parseExBulk(raw); return !!b && b.id === id && b.addr.every((x, i) => x === addr[i]); },
});
const fullDump = [
  ...Array.from({ length: 128 }, (_, i) => dumpStep(`Performance ${i + 1}`, EX_ID, [0x11, 0, i], 'Performances', 0.9, 4000)),
  ...[[3, 'Internal 1'], [4, 'Internal 2']].flatMap(([b, name]) => Array.from({ length: 128 }, (_, i) => dumpStep(`${name} voice ${i + 1}`, EX_ID, [0x50 + b, 0, i], `${name} voices`, 0.4, 9000))),
  ...Array.from({ length: 16 }, (_, i) => dumpStep(`VL${257 + i}`, VL_ID, [0x31, 0, i], 'User VL voices', 0.5, 3000)),
  ...[[1, 'Preset 1'], [2, 'Preset 2']].flatMap(([b, name]) => Array.from({ length: 128 }, (_, i) => dumpStep(`${name} voice ${i + 1}`, EX_ID, [0x50 + b, 0, i], 'Preset voices (read only)', 0.4, 9000, true, `${name} voices`))),
  dumpStep('Voice edit buffer', EX_ID, [0x40, 0, 0], 'Edit buffers', 0.4, 9000, true),
  dumpStep('VL edit buffer', VL_ID, [0x20, 0, 0], 'Edit buffers', 0.5, 3000, true),
  dumpStep('Performance edit buffer, common', EX_ID, [0x10, 0, 0], 'Edit buffers', 0.1, 3000, true),
  ...Array.from({ length: 16 }, (_, p) => dumpStep(`Performance edit buffer, part ${p + 1}`, EX_ID, [0x30 + p, 0, 0], 'Edit buffers', 0.1, 3000, true)),
];

// ---------------------------------------------------------------- pacing (def.gapAfter)
// The pause the EX5 needs after a message before the next, from the start of the message (the client schedules the
// next one at its start + this): the time the message takes at DIN speed (5 % margin) and what the unit then does.
// Measured on the unit (stage 6, tools/yamaha/ex5_pace_plan.mjs): see docs/devices/yamaha-ex5.md "Pacing".
export const PACE = {
  voice: 300, // a normal voice bulk: the unit loads it (requests in this time are ignored)
  drum: 600, // a drum voice of up to 61 keys
  bigDrum: 1000, // a drum voice of more than 61 keys, before the element bulks of keys 62 on (0 was enough)
  element: 60, // an element bulk (60 kk 00)
  program: 300, // a program change: the unit loads the voice
  key: 150, // a remote panel key (0A 00 kk)
  // INC / YES released in a panelStore: the store itself. It ends 1.6-1.9 s after the release (stage 8: the EX5 then
  // sends the bank select and program change of the stored voice and selects it); with 1.5 s the closing EXIT came
  // just before that end. 3 s leaves a second after it.
  store: 3000,
};
const DIN_MS = (n) => (n / 3125) * 1000 * 1.05;
function gapAfter(bytes) {
  const b = bytes?.[0] === 0xf0 ? parseExBulk(bytes) : null;
  if (b && b.id === EX_ID) {
    if (b.addr[0] === 0x60) return DIN_MS(bytes.length) + PACE.element;
    if (isVoiceBulk(bytes)) {
      const u = unpack7(b.raw.subarray(0, 80));
      if (!isDrumData(u)) return DIN_MS(bytes.length) + PACE.voice;
      return DIN_MS(bytes.length) + (u[KEY_COUNT] > MAX_KEYS_AT_SPEED ? PACE.bigDrum : PACE.drum);
    }
    return 0;
  }
  if (bytes?.[0] === 0xf0 && bytes[1] === YAMAHA && (bytes[2] & 0xf0) === 0x10 && bytes[3] === EX_ID && bytes[4] === 0x0a) {
    // INC / YES released: in a panelStore the EX5 now stores the voice (it answers no request for 1.6-1.9 s: measured)
    return bytes[6] === REMOTE.INC && bytes[7] === 0 ? PACE.store : PACE.key;
  }
  if (bytes && (bytes[0] & 0xf0) === 0xc0) return PACE.program;
  return 0;
}

// ---------------------------------------------------------------- sending a dump back (Branch Library)
// def.rewriteOnSend: a voice bulk to an Internal 1 / 2 slot (53 / 54 00 nn) is not sent as it is: a bulk store skips
// the element allocation of the EX5 STORE and keeps the slot's old element count (stage 6: a 4-element voice over a
// 3-element one lost its 4th element; stage 4: a drum kit broke the slot and hung the unit). It goes as the EX5's own
// STORE of that slot (panelStore) with the voice in the edit buffer (a kit over 61 keys: the whole voice, then its
// element bulks). A kit of more than 61 keys to the edit buffer (40 00 00) goes as drumSendMsgs. The voice data stays
// as dumped (bytes 11 / 12 too), apart from AWM element byte 124 bit 7 (withoutB124). Checked on the unit in stages 7
// and 8 (docs/devices/yamaha-ex5.md "Sending a dump back").
/** The voice data u (8-bit) holds its common block and every element (drum key) its header says it has. */
const completeVoice = (u) => {
  if (u.length < COMMON) return false;
  const n = isDrumData(u) ? Math.min(KEYS, u[KEY_COUNT]) : [0, 1, 2, 3].filter((e) => (u[14] >> e) & 1).length;
  return n >= 1 && u.length >= COMMON + n * ELEMENT;
};
/** {bank: bank select LSB 2 / 3, i, u: the 8-bit data} of a voice bulk to an Internal 1 / 2 slot that can be stored. */
function internalVoice(bytes) {
  const b = parseExBulk(bytes);
  if (!b?.ok || b.id !== EX_ID || (b.addr[0] !== 0x53 && b.addr[0] !== 0x54) || b.addr[1] !== 0) return null;
  const u = unpack7(b.raw);
  return completeVoice(u) ? { bank: b.addr[0] === 0x53 ? 2 : 3, i: b.addr[2], u } : null;
}
/** The messages that put the voice data u (8-bit, as dumped) into the voice edit buffer. */
function editBufferMsgs(ctx, u) {
  const d = isDrumData(u) ? drumFromBulk(u) : voiceFromBulk(u);
  d[11] = u[11]; // the decoders clear bit 7 of bytes 11 / 12 (the edit buffer's flags): keep them as dumped
  d[12] = u[12];
  return isDrumData(u) ? drumSendMsgs(ctx, d) : [voiceMsgFor(ctx, d)];
}
export function rewriteOnSend(bytes, ctx) {
  const b = parseExBulk(bytes);
  if (!b?.ok || b.id !== EX_ID) return null;
  if (b.addr[0] === 0x40 && b.addr[1] === 0 && b.addr[2] === 0) {
    const u = unpack7(b.raw);
    return isDrumData(u) && u[KEY_COUNT] > MAX_KEYS_AT_SPEED && completeVoice(u) ? editBufferMsgs(ctx, u) : null;
  }
  const v = internalVoice(bytes);
  return v ? panelStore(ctx, v.bank, v.i, editBufferMsgs(ctx, v.u)) : null;
}

const def = {
  unitSetup: [
    { name: 'Device No', value: 'the editor\'s SysEx device ID, or all', where: 'UTILITY, MIDI display', need: 'everything this editor reads and sends.', required: true, more: 'Off: the EX5 takes no SysEx.' },
    { name: 'Receive Pgm Chng', value: 'on', where: 'UTILITY, MIDI display', need: 'Play.' },
  ],
  sysex: { manufacturer: [YAMAHA], deviceIdDefault: 0 },
  minGap: 40,
  gapAfter,
  rewriteOnSend,
  // what still cannot go back (applied after rewriteOnSend): a voice bulk to Internal 1 / 2 that rewriteOnSend could
  // not turn into a store (damaged: checksum or length) and the preset voices (the receiver ignores 51 / 52 00 nn)
  skipOnSend: (bytes) => {
    const b = parseExBulk(bytes);
    if (!b || b.id !== EX_ID) return null;
    if (b.addr[0] === 0x53 || b.addr[0] === 0x54) return 'damaged voice bulk(s) to Internal 1 / 2 (checksum or length wrong: not stored)';
    if (b.addr[0] === 0x51 || b.addr[0] === 0x52) return 'preset voice(s) (the EX5 presets are read only)';
    return null;
  },
  describe: (raw) => {
    const b = parseExBulk(raw);
    if (b) return `EX ${b.id === VL_ID ? 'VL ' : ''}bulk ${b.addr.map((x) => x.toString(16).padStart(2, '0')).join(' ')}, ${b.raw.length} bytes${b.ok ? '' : ' (checksum wrong)'}${isVoiceBulk(raw) ? ` "${voiceName(unpack7(b.raw))}"` : ''}`;
    const pc = parseExParam(raw);
    if (pc && (pc.id === EX_ID || pc.id === VL_ID)) return `EX parameter ${pc.addr.map((x) => x.toString(16).padStart(2, '0')).join(' ')} = ${pc.value}`;
    if (isExRequest(raw)) return 'EX dump request';
    return null;
  },
  // the identity reply's member code (byte 9): 33h EX5, 34h EX7, 40h EX5R (one main program serves all three; the EX7
  // has no VL: its receiver ignores model 57h, and the VL, AN-layer and AN+FDSP voice types are EX5 / EX5R only)
  describeIdentity: (raw) => (raw?.[1] === 0x7e && raw[5] === YAMAHA && raw[6] === 0x00 && raw[7] === 0x41 ? ({ 0x33: 'Yamaha EX5', 0x34: 'Yamaha EX7', 0x40: 'Yamaha EX5R' })[raw[9]] ?? null : null),
  recognise: (raw) => { const b = parseExBulk(raw); return !!b && (b.id === EX_ID || b.id === VL_ID); },
  isOwn: (raw) => { const b = parseExBulk(raw); return !!b && (b.id === EX_ID || b.id === VL_ID); },
  isRequest: isExRequest,
  libraryItems,
  fullDump,
  objects: [voiceObj, drumObj, perfObj, vlObj],
  requests: [
    { label: 'Voice edit buffer (Voice mode)', bytes: (ctx) => exRequest(dev(ctx), EX_ID, [0x40, 0, 0]) },
    { label: 'VL edit buffer', bytes: (ctx) => exRequest(dev(ctx), VL_ID, [0x20, 0, 0]) },
    { label: 'User VL voice VL257', bytes: (ctx) => exRequest(dev(ctx), VL_ID, [0x31, 0, 0]) },
    { label: 'Performance edit buffer, common', bytes: (ctx) => exRequest(dev(ctx), EX_ID, [0x10, 0, 0]) },
    { label: 'Performance 1', bytes: (ctx) => exRequest(dev(ctx), EX_ID, [0x11, 0, 0]), timeout: 3000 },
    { label: 'Internal 1 voice 1', bytes: (ctx) => exRequest(dev(ctx), EX_ID, [0x53, 0, 0]), timeout: 6000 },
  ],
};

export { voiceObj, drumObj, drumParams, perfObj, perfParams, params, paramMsg, COMMON, ELEMENT, isDrum };
export default def;
