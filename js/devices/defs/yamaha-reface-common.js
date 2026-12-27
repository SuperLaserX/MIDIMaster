// Yamaha reface CS, DX, CP and YC (OS 1.30): their SysEx messages, places and settings, as their own programs take them
// (docs/devices/yamaha-reface-cs.md, yamaha-reface-dx.md, yamaha-reface-cp.md, yamaha-reface-yc.md).
//   change   F0 43 1n 7F 1C mm  aa aa aa  vv..  F7      request  F0 43 3n 7F 1C mm aa aa aa F7
//   bulk     F0 43 0n 7F 1C cc cc mm  aa aa aa  data  sum F7      its request  F0 43 2n 7F 1C mm aa aa aa F7

export const YAMAHA = 0x43, GROUP = [0x7f, 0x1c];
export const MODEL = { CS: 0x03, CP: 0x04, DX: 0x05, YC: 0x06 };
/** The two keyboards with a looper and tempo (one program for both); the CP and the YC share another. */
export const isSynth = (model) => model === MODEL.CS || model === MODEL.DX;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const sumOf = (list) => -list.reduce((a, b) => a + b, 0) & 127;

export const change = (model, at, values, ctx) => [0xf0, YAMAHA, 0x10 | dev(ctx), ...GROUP, model, ...at, ...values, 0xf7];
export const bulkRequest = (model, at, ctx) => [0xf0, YAMAHA, 0x20 | dev(ctx), ...GROUP, model, ...at, 0xf7];
export const bulk = (model, at, data, ctx) => {
  const body = [model, ...at, ...data], n = body.length;
  return [0xf0, YAMAHA, dev(ctx), ...GROUP, n >> 7, n & 127, ...body, sumOf(body), 0xf7];
};

/** A message of these units: {kind: 'bulk' | 'change' | 'bulkRequest' | 'request', model, at: [3], data, ok} or null. */
export function parse(raw) {
  const m = Array.from(raw ?? []), end = m.length - 1;
  if (m[0] !== 0xf0 || m[1] !== YAMAHA || m[3] !== GROUP[0] || m[4] !== GROUP[1] || m[end] !== 0xf7 || end < 9) return null;
  const kind = ['bulk', 'change', 'bulkRequest', 'request'][m[2] >> 4];
  if (!kind) return null;
  if (kind !== 'bulk') return { kind, model: m[5], at: m.slice(6, 9), data: m.slice(9, end), ok: true };
  if (end < 12) return null;
  const body = m.slice(7, end - 1);
  return { kind, model: m[7], at: m.slice(8, 11), data: m.slice(11, end - 1), ok: body.length === m[5] * 128 + m[6] && sumOf(body) === m[end - 1] };
}
export const isAt = (m, at) => at.every((v, i) => m.at[i] === v);

/** The start and the end of a whole sound: the edit buffer, or memory n. */
export const EDIT = [0x0f, 0x00];
const HEAD = 0x0e, FOOT = 0x0f;
export const isHead = (m) => m?.kind === 'bulk' && m.at[0] === HEAD;
export const isFoot = (m) => m?.kind === 'bulk' && m.at[0] === FOOT;
export const wrap = (model, place, blocks, ctx) => [bulk(model, [HEAD, ...place], [], ctx), ...blocks.map(([at, data]) => bulk(model, at, data, ctx)), bulk(model, [FOOT, ...place], [], ctx)];
export const soundRequest = (model, place, ctx) => bulkRequest(model, [HEAD, ...place], ctx);

/** What the units do with the other addresses: 1x puts the unit back to its start, 7x is the maker's; 43 73 01 reads and writes program memory. */
export function blocked(raw) {
  const m = Array.from(raw ?? []);
  if (m[0] === 0xf0 && m[1] === YAMAHA && m[2] === 0x73) return true;
  const p = parse(raw);
  return !!p && p.model >= MODEL.CS && p.model <= MODEL.YC && ((p.at[0] & 0x70) === 0x70 || (p.at[0] & 0x70) === 0x10);
}

/** Changes and blocks into the bytes of one object: takes(m) -> the offset of the message's first byte, or null. */
export function apply(msgs, data, takes) {
  const d = Uint8Array.from(data);
  let count = 0;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m?.ok || (m.kind !== 'bulk' && m.kind !== 'change')) continue;
    const o = takes(m);
    if (o === null || o === undefined) continue;
    m.data.forEach((v, i) => { if (o + i < d.length) d[o + i] = v; });
    count++;
  }
  return { data: d, count };
}

/** A whole sound: the messages from its start to its end, however many come. */
export async function readSound(api, model, place) {
  const got = [];
  let done = false;
  await api.g.client.request(Uint8Array.from(soundRequest(model, place, api.ctx)), {
    timeout: 1500,
    collect: (_m, raw) => {
      const m = parse(raw);
      if (!m?.ok || m.model !== model || m.kind !== 'bulk' || (!got.length && !(isHead(m) && isAt(m, [HEAD, ...place])))) return false;
      got.push(Array.from(raw));
      done = isFoot(m);
      return true;
    },
    complete: () => done,
  });
  return got;
}

// ------------------------------------------------------------------ the system settings
export const SYSTEM_SIZE = 32, SYSTEM_AT = [0, 0, 0];
const OFF_ON = [[0, 'Off'], [1, 'On']];
const signed = (v) => (v > 0 ? `+${v}` : String(v));
export const CHANNEL_ALL = 16;
const channels = (last) => [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), last];
export const tuneHz = (v) => 440 * 2 ** ((v - 1024) / 12000);
export const tuneOf = (hz) => Math.round(1024 + 12000 * Math.log2(hz / 440));
// the tuning is four bytes of four bits; the first is always 0 (0-2047)
const tuneBytes = (v) => [0, (v >> 8) & 7, (v >> 4) & 15, v & 15];
const TUNE = {
  get: (d) => ((d[3] & 7) << 8) | ((d[4] & 15) << 4) | (d[5] & 15),
  set: (d, v) => d.set(tuneBytes(v), 2),
};

export const systemInit = (model) => Uint8Array.from([0, 16, 0, 4, 0, 0, 1, 64, ...(isSynth(model) ? [0, 120, 32, 1, 1, 1, 0, 0x4c, 1] : [0, 0, 0, 0, 1, 1, 0, 0, 0]), ...new Array(15).fill(0)]);

export function systemParams(model) {
  const cs = model === MODEL.CS, dx = model === MODEL.DX;
  const p = (offset, key, group, label, more) => ({ offset, key, group, label, ...more });
  const s = (at, value) => (_v, ctx, d) => change(model, [0, 0, at], value(d), ctx);
  return [
    p(0, 'txChannel', 'MIDI', 'Transmit channel', { options: channels([127, 'Off']), help: 'The channel of the keys and the panel.' }),
    p(1, 'rxChannel', 'MIDI', 'Receive channel', { options: channels([CHANNEL_ALL, 'All']) }),
    p(14, 'midiControl', 'MIDI', 'MIDI control', { options: OFF_ON, help: 'On: the panel sends control changes and the unit follows them. This editor needs it only to follow the panel.' }),
    p(6, 'local', 'MIDI', 'Local control', { options: OFF_ON, help: 'Off: the keys and the panel do not play the unit itself.' }),
    { key: 'tune', group: 'Tuning', label: 'Master tune', offset: 2, min: 0, max: 2047, ...TUNE, format: (v) => `${tuneHz(v).toFixed(1)} Hz`, parse: (t) => { const f = parseFloat(t); return f > 300 && f < 600 ? Math.max(0, Math.min(2047, tuneOf(f))) : undefined; }, send: s(2, (d) => Array.from(d.slice(2, 6))) },
    p(7, 'transpose', 'Tuning', 'Transpose', { min: 52, max: 76, format: (v) => signed(v - 64), help: 'Semitones, for the whole unit.' }),
    ...(cs ? [p(15, 'bendRange', 'Tuning', 'Pitch bend range', { min: 40, max: 88, format: (v) => signed(v - 64), help: 'Semitones; below 0 the lever works the other way.' })] : []),
    ...(!isSynth(model) ? [] : [{ key: 'tempo', group: 'Looper', label: 'Tempo', offset: 8, min: 30, max: 300, control: 'number', get: (d) => d[8] * 128 + d[9], set: (d, v) => { d[8] = v >> 7; d[9] = v & 127; }, send: s(8, (d) => [d[8], d[9]]) },
    ...(!dx ? [] : [p(16, 'guide', 'Looper', 'Guide sound', { options: OFF_ON, readOnly: true, help: 'Read only over MIDI.' })]),
    p(19, 'guideType', 'Looper', 'Guide sound type', { options: [[0, 'Guide sound'], [1, 'Click']] }),
    p(17, 'quantize', 'Looper', 'Quantize', { options: OFF_ON }),
    p(18, 'quantizeTiming', 'Looper', 'Quantize timing', { options: [[0, 'Sixteenth notes'], [1, 'Eighth-note triplets']] })]),
    p(11, 'sustainPedal', 'Unit', 'Sustain pedal', { options: [[0, 'FC3'], [1, 'FC4 / FC5']] }),
    ...(cs ? [p(20, 'footJack', 'Unit', 'Foot jack', { options: [[0, 'Foot volume'], [1, 'Sustain']] })] : []),
    p(13, 'speaker', 'Unit', 'Speaker', { options: OFF_ON, help: 'Off: the built-in speakers are silent.' }),
    p(12, 'autoOff', 'Unit', 'Auto power off', { options: OFF_ON, help: 'On: the unit switches off after a time without use.' }),
    ...(!dx ? [] : [p(10, 'contrast', 'Unit', 'LCD contrast', { min: 0, max: 63 })]),
  ];
}

const systemTakes = (model) => (m) => (m.model === model && m.at[0] === 0 && m.at[1] === 0 ? m.at[2] : null);
export const systemMessages = (model, d, ctx) => [bulk(model, SYSTEM_AT, Array.from(d.slice(0, SYSTEM_SIZE)), ctx)];

export function systemObject(model, name) {
  const params = systemParams(model);
  const match = (raw) => { const m = parse(raw); return !!m?.ok && m.kind === 'bulk' && m.model === model && isAt(m, SYSTEM_AT); };
  return {
    key: 'system', page: 'System', icon: '⚙', label: 'System', size: SYSTEM_SIZE, autoLoad: true, cols: 2, mainlib: false,
    init: () => systemInit(model), params,
    request: (ctx) => bulkRequest(model, SYSTEM_AT, ctx), match, decode: (raw) => apply([raw], systemInit(model), systemTakes(model)).data,
    sendParam: (p, v, d, ctx) => change(model, [0, 0, p.offset], [v], ctx),
    note: `Live over MIDI; the ${name} keeps these settings.`,
    sendAll: { label: `Send to ${name}`, title: 'Send every setting on this page', memory: true, build: (d, ctx) => systemMessages(model, d, ctx) },
    toSyx: (d, ctx) => systemMessages(model, d, ctx).flat(),
    fromSyx: (msgs) => { const r = apply(msgs, systemInit(model), systemTakes(model)); return r.count ? r.data : null; },
  };
}
export const systemStep = (model) => ({
  label: 'System', group: 'System', entry: 'System', seconds: 0.1, expect: 1, retry: 1, timeout: 1500, bytes: (ctx) => bulkRequest(model, SYSTEM_AT, ctx),
  accept: (raw) => { const m = parse(raw); return !!m?.ok && m.kind === 'bulk' && m.model === model && isAt(m, SYSTEM_AT); },
});

/** What all four editors have in common. */
export function unitDef(model, family) {
  return {
    sysex: { manufacturer: [YAMAHA], model: [...GROUP, model], deviceIdDefault: 0 },
    deviceId: false,
    identity: { family: [family[0], family[1]], model: [family[2], family[3]], ownId: true }, // it answers device numbers 0-15, never 127
    minGap: 10,
    recognise: (raw) => { const m = parse(raw); return !!m && m.model === model && (m.kind === 'bulk' || m.kind === 'change') && !blocked(raw); },
    isOwn: (raw) => parse(raw)?.model === model,
    isRequest: (raw) => /equest/.test(parse(raw)?.kind ?? ''),
    neverSend: (raw) => (blocked(raw) ? 'a service message: it may put the whole unit back to its start values' : null),
    skipOnSend: (raw) => (blocked(raw) ? 'service message' : null),
  };
}
/** The channel that a message must have to be heard. */
export const channelOf = (ctx) => { const c = ctx?.data?.system?.[1]; return c >= 0 && c < 16 ? c : ctx?.channel ?? 0; };

/**
 * Panel moves with MIDI control on, into the open sound: take(raw, data) -> true when it changed. The page is drawn a
 * few times a second. Goes into def.status, which runs when a connection opens.
 */
export function followPanel(key, take) {
  const st = { g: null, off: null };
  return (g) => {
    if (st.g === g) return;
    st.off?.(); st.g = g; st.off = null;
    let timer = null;
    const off = g?.transport?.on?.('midi', (raw) => {
      const d = g.objectData?.[key];
      if (!d || (raw[0] & 0xf0) !== 0xb0 || !take(raw, d)) return;
      timer ??= setTimeout(() => { timer = null; g.emit?.('object', key); }, 80);
    });
    st.off = () => { off?.(); clearTimeout(timer); };
  };
}
