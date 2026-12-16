// MIDI-CI Property Exchange for the Korg opsix (Korg's "opsix Property Exchange MIDI Implementation" 1.0 and
// "Resource List" 1.0, checked on an opsix with OS 3.1.2, 2026-12-15).
//
// The opsix answers Discovery (7E 7F 0D 70) with its MUID and "Property Exchange supported", then Get Property Data
// (0D 34) for DeviceInfo, ChannelList, ProgramList, X-ParameterList and X-ProgramEdit; the reply (0D 35) comes in
// chunks of up to 485 data bytes (it takes and sends SysEx up to 512 bytes). Nothing can be set: every resource says
// canSet "none". ProgramList is read in pages ({"offset", "limit"}): one 45-chunk reply of all 500 names was lost by
// Windows' MIDI driver twice, 50 names a page always arrived.
//
// Subscriptions (0D 38 {"command": "start", "resource"}; reply 0D 39 {"status": 200, "subscribeId"}), checked on the
// unit 2026-12-15 (re/korg/opsix/work/sub_probe.py, pc_probe.py): subscribeId "op_chlst" (ChannelList), "op_param"
// (X-ProgramEdit), "op_pglst" (ProgramList). A change of one of the 22 values (panel, CC, or the motion sequence
// moving it) comes as 0D 38 {"command": "partial", "subscribeId": "op_param"} with a JSON patch of the display text
// only, e.g. {"/currentValues/20/displayValue": "On"}; a program change as {"command": "notify"} (no body) for
// op_chlst and op_param: read the resource again. The receiver answers each with 0D 39 {"status": 200}.
//
// USB and DIN (checked 2026-12-15 with the opsix on both at once): the opsix sends every MIDI-CI reply, the identity
// reply and its MIDI clock out of both MIDI OUT and USB, whichever port the request came in on. Over DIN the editor
// declares a 128-byte receivable SysEx size in its Discovery (DIN_MAX_SYSEX: longer messages were lost through the
// interface), and the opsix chunks its replies to fit. A session belongs to one port: another port, another Discovery.
//
// Pure builders and parsers here (tested); peGet() runs a request through the generic client.

export const CI_VERSION = 0x01; // MIDI-CI message version 1.1, as the opsix sends
const enc = new TextEncoder();
const dec = new TextDecoder();

export const muidBytes = (m) => [0, 1, 2, 3].map((i) => (m >> (7 * i)) & 0x7f);
export const muidOf = (b, at) => b[at] | (b[at + 1] << 7) | (b[at + 2] << 14) | (b[at + 3] << 21);
const u14 = (n) => [n & 0x7f, (n >> 7) & 0x7f];
const g14 = (b, i) => b[i] | (b[i + 1] << 7);

/** A random MUID for this editor (28 bits, not a broadcast or reserved value). */
export function newMuid(rand = Math.random) {
  return 1 + Math.floor(rand() * 0x0ffffef0);
}

/** The largest SysEx the editor takes over USB (the opsix itself sends at most 512 bytes). */
export const USB_MAX_SYSEX = 0x3fff;
/** Over DIN the editor asks for messages of 128 bytes at most. The opsix sends its replies in chunks of up to 512 bytes
 *  5 ms apart; on DIN (checked 2026-12-15 through a Roland OCTA-CAPTURE) messages longer than about 250 bytes were
 *  mostly lost (the interface's driver reports them broken part-way), up to 250 bytes always arrived. The opsix honours
 *  the size an initiator declares in its Discovery: 192 and 128 both passed every read; 128 leaves margin and costs
 *  about 8% (X-ProgramEdit 650 ms instead of 604, USB 217). re/korg/opsix/din/maxsx.py, tools/korg/opsix_live.mjs. */
export const DIN_MAX_SYSEX = 128;
export const maxSysexFor = (link) => (link?.key === 'din' ? DIN_MAX_SYSEX : USB_MAX_SYSEX);

/** Discovery (0D 70) from `me`: manufacturer 7D (non-commercial), PE supported, takes SysEx up to `maxSysex` bytes
 *  (the opsix then sends nothing longer: its PE replies come in chunks that fit). */
export function discovery(me, maxSysex = USB_MAX_SYSEX) {
  const n = Math.max(128, Math.min(0x0fffffff, maxSysex | 0));
  return [0xf0, 0x7e, 0x7f, 0x0d, 0x70, CI_VERSION, ...muidBytes(me), 0x7f, 0x7f, 0x7f, 0x7f,
    0x7d, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0x08, ...muidBytes(n), 0xf7];
}

/** The opsix's Discovery Reply: {muid, to, manufacturer, family, model, version, category, maxSysex} or null. */
export function parseDiscoveryReply(b) {
  if (!b || b.length < 30 || b[0] !== 0xf0 || b[1] !== 0x7e || b[3] !== 0x0d || b[4] !== 0x71) return null;
  return {
    muid: muidOf(b, 6), to: muidOf(b, 10), manufacturer: [b[14], b[15], b[16]], family: [b[17], b[18]], model: [b[19], b[20]],
    version: [b[21], b[22], b[23], b[24]], category: b[25], maxSysex: b[26] | (b[27] << 7) | (b[28] << 14) | (b[29] << 21),
  };
}

/** Inquiry: Property Exchange Capabilities (0D 30). */
export const peCapabilities = (me, dev) => [0xf0, 0x7e, 0x7f, 0x0d, 0x30, CI_VERSION, ...muidBytes(me), ...muidBytes(dev), 1, 0xf7];

/** Inquiry: Get Property Data (0D 34) for a header {resource, offset?, limit?}. */
export function peGetMessage(me, dev, rid, header) {
  const h = Array.from(enc.encode(JSON.stringify(header)));
  return [0xf0, 0x7e, 0x7f, 0x0d, 0x34, CI_VERSION, ...muidBytes(me), ...muidBytes(dev), rid & 0x7f, ...u14(h.length), ...h,
    ...u14(1), ...u14(1), ...u14(0), 0xf7];
}

/** One chunk of a Get Property Data Reply (0D 35), or of a subscription message (0D 38) or its reply (0D 39):
 *  {sub, from, to, rid, header (object | null), chunks, chunk, data (bytes)}. */
export function parsePeReply(b, subs = [0x35]) {
  if (!b || b.length < 21 || b[0] !== 0xf0 || b[1] !== 0x7e || b[3] !== 0x0d || !subs.includes(b[4])) return null;
  const rid = b[14];
  const hl = g14(b, 15);
  const hb = b.slice(17, 17 + hl);
  const j = 17 + hl;
  const n = g14(b, j);
  const k = g14(b, j + 2);
  const dl = g14(b, j + 4);
  const data = b.slice(j + 6, j + 6 + dl);
  if (data.length !== dl) return null;
  let header = null;
  if (hl) { try { header = JSON.parse(dec.decode(Uint8Array.from(hb))); } catch { header = null; } }
  return { sub: b[4], from: muidOf(b, 6), to: muidOf(b, 10), rid, header, chunks: n, chunk: k, data: Uint8Array.from(data) };
}

/** A subscription message (0D 38) from the unit, or a reply to ours (0D 39). */
export const parseSubscription = (b) => parsePeReply(b, [0x38, 0x39]);

/** Subscription (0D 38) from `me`: {command: 'start', resource} or {command: 'end', subscribeId}. */
export function subscribeMessage(me, dev, rid, header) {
  const h = Array.from(enc.encode(JSON.stringify(header)));
  return [0xf0, 0x7e, 0x7f, 0x0d, 0x38, CI_VERSION, ...muidBytes(me), ...muidBytes(dev), rid & 0x7f, ...u14(h.length), ...h,
    ...u14(1), ...u14(1), ...u14(0), 0xf7];
}

/** Reply to Subscription (0D 39) {"status": 200}: the answer to each message the unit sends on a subscription. */
export function subscriptionOk(me, dev, rid) {
  const h = Array.from(enc.encode('{"status":200}'));
  return [0xf0, 0x7e, 0x7f, 0x0d, 0x39, CI_VERSION, ...muidBytes(me), ...muidBytes(dev), rid & 0x7f, ...u14(h.length), ...h,
    ...u14(1), ...u14(1), ...u14(0), 0xf7];
}

/** Invalidate MUID (0D 7E): sent when the editor lets go of the unit (ends its subscriptions). */
export const invalidateMuid = (me) => [0xf0, 0x7e, 0x7f, 0x0d, 0x7e, CI_VERSION, ...muidBytes(me), 0x7f, 0x7f, 0x7f, 0x7f, ...muidBytes(me), 0xf7];

/** A "partial" body {"/currentValues/20/displayValue": "On"} as [[index, field, value]]. */
export function patchEntries(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  return Object.entries(body).flatMap(([k, v]) => {
    const m = /^\/currentValues\/(\d+)\/(\w+)$/.exec(k);
    return m ? [[Number(m[1]), m[2], v]] : [];
  });
}

/** Joins the chunks of one reply: {header, body (parsed JSON or null), complete}. */
export function assemble(parts) {
  if (!parts.length) return { header: null, body: null, complete: false };
  const n = Math.max(...parts.map((p) => p.chunks));
  const byNo = new Map(parts.map((p) => [p.chunk, p]));
  const complete = n > 0 && [...Array(n).keys()].every((i) => byNo.has(i + 1));
  const header = parts.find((p) => p.header)?.header ?? null;
  if (!complete) return { header, body: null, complete };
  const len = [...byNo.values()].reduce((a, p) => a + p.data.length, 0);
  const all = new Uint8Array(len);
  let at = 0;
  for (let i = 1; i <= n; i++) { all.set(byNo.get(i).data, at); at += byNo.get(i).data.length; }
  let body = null;
  if (len) { try { body = JSON.parse(dec.decode(all)); } catch { body = null; } }
  return { header, body, complete };
}

// ------------------------------------------------------------------ through the generic client
const sessions = new WeakMap(); // g -> {me, dev, rid, port, max, info}
const starting = new WeakMap(); // g -> the Discovery under way

const portOf = (g) => g.transport?.output?.name ?? '';

/** Discovery once per port: the opsix's MUID (kept on the device state). On another port (USB <-> DIN: another size
 *  limit) the old MUID is invalidated first (its subscriptions end) and Discovery runs again. */
export async function ciSession(api) {
  const g = api.g;
  const s = sessions.get(g);
  const port = portOf(g);
  if (s?.dev && s.port === port && !s.stale) return s;
  if (starting.has(g)) return starting.get(g);
  const run = (async () => {
    if (s?.me) { sessions.delete(g); await g.client.send(Uint8Array.from(invalidateMuid(s.me)), { noReply: true }).catch(() => {}); }
    const me = newMuid();
    // the device state's link (def.link); without one (a tool's state), the port name: the opsix's own USB port is "opsix<N>"
    const max = maxSysexFor(g.link !== undefined ? g.link : port ? { key: /opsix/i.test(port) ? 'usb' : 'din' } : null);
    let res = null;
    try {
      res = await g.client.request(Uint8Array.from(discovery(me, max)), {
        collect: (_m, raw) => { const p = parseDiscoveryReply(raw); return !!p && p.to === me; }, complete: (list) => list.length >= 1, timeout: 2500,
      });
    } catch { res = null; }
    const raw = (res?.messages || []).map((m) => m.raw ?? m).find((r) => parseDiscoveryReply(r));
    const info = raw && parseDiscoveryReply(raw);
    if (!info) throw new Error('The opsix did not answer MIDI-CI Discovery (Property Exchange needs SysEx both ways: USB, or a MIDI interface that passes SysEx).');
    const out = { me, dev: info.muid, rid: 0, info, port, max };
    sessions.set(g, out);
    await g.client.send(Uint8Array.from(peCapabilities(me, info.muid)), { noReply: true });
    return out;
  })();
  starting.set(g, run);
  try { return await run; } finally { starting.delete(g); }
}

/** Ends the editor's MIDI-CI session (Invalidate MUID: the opsix drops its subscriptions). */
export async function endSession(g) {
  const s = sessions.get(g);
  sessions.delete(g);
  if (!s?.me) return;
  const bytes = Uint8Array.from(invalidateMuid(s.me));
  // at once, not queued: the page may be closing (its queue is dropped right after)
  if (g.client.sendNow) g.client.sendNow(bytes); else await g.client.send(bytes).catch(() => {});
}

/** The session open now ({me, dev, port, max, info}) or null. */
export const sessionOf = (g) => sessions.get(g) || null;

/** Get one resource: {header, body}. With no full reply the request is made once more in a new session: the opsix
 *  takes a new MUID after an Invalidate MUID that names it (checked 2026-12-15) and answers nothing sent to the old one
 *  (nor Discovery from the initiator MUID that invalidated it). */
export async function peGet(api, header, { timeout = 6000, again = true } = {}) {
  const s = await ciSession(api);
  s.rid = (s.rid + 1) & 0x7f;
  const rid = s.rid;
  const mine = (raw) => { const p = parsePeReply(raw); return p && p.rid === rid && p.to === s.me ? p : null; };
  let res;
  try {
    res = await api.g.client.request(Uint8Array.from(peGetMessage(s.me, s.dev, rid, header)), {
      collect: (_m, raw) => !!mine(raw),
      complete: (list) => assemble(list.map((m) => mine(m.raw ?? m)).filter(Boolean)).complete,
      timeout,
    });
  } catch (err) {
    // only a request that went out and timed out (not one refused before it was sent, e.g. during a dump)
    if (!again || err?.cancelled || !/^No reply/.test(err?.message || '')) throw err;
    if (sessions.get(api.g) === s) s.stale = true; // ciSession: Invalidate MUID for it, then Discovery from a new MUID
    return peGet(api, header, { timeout, again: false });
  }
  const got = assemble((res.messages || []).map((m) => mine(m.raw ?? m)).filter(Boolean));
  if (!got.complete) throw new Error(`The opsix sent only part of ${header.resource}.`);
  if (got.header?.status && got.header.status !== 200) throw new Error(`The opsix refused ${header.resource} (status ${got.header.status}).`);
  return got;
}

/** All 500 programs: [{title, bankPC: [msb, lsb, pc]}], read 50 at a time. */
export async function programList(api, page = 50) {
  const out = [];
  let total = null;
  while (total === null || out.length < total) {
    const { header, body } = await peGet(api, { resource: 'ProgramList', offset: out.length, limit: page });
    if (!Array.isArray(body) || !body.length) break;
    total = header?.totalCount ?? out.length + body.length;
    out.push(...body);
  }
  return out;
}

export const _test = { u14, g14 };
