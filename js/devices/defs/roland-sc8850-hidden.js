// Roland SC-8850: the settings of a part that its manual and its dumps do not have (docs/devices/roland-sc8850.md), for the parts of
// groups A and B: C and D take no single settings over the MIDI sockets.
//   40 4x 19       0: the part is silent; any other value: it plays (the OS only looks whether it is 0)
//   40 1x 38       note delay; the only one that RQ1 reads
//   40 4x 30-37    user values: added to 40 1x 30-37 of the part. 40 4x 38: added to the note delay
// A new tone, a program change and a whole send of the parts set the user values back to 0, but not those of a drum part; a GS
// reset sets all back.
// 40 1x 60 (the smaller steps of the scale tuning on the SC-88) is stored and read back here, but nothing in the OS uses it.
import { dt1, parseDt1, readBlock } from '../../core/midi/roland.js';
import { GS_MODEL, BLOCK_OF_PART } from './roland-gs.js';
import { partName } from './roland-sc88-common.js';

const VALUES = ['Vib. Rate', 'Vib. Depth', 'Cutoff Freq', 'Resonance', 'Attack Time', 'Decay Time', 'ReleaseTime', 'Vib. Delay'] /* as on the Parts page */;
const [MUTE, DELAY, USER, USER_DELAY, ROW] = [0, 1, 2, 10, 11], START = Uint8Array.from([127, ...Array(ROW - 1).fill(64)]);
/** Until a note sounds, measured in the OS; a tone with a delay of its own adds it. */
const WAITS = [[64, 0], [65, 7], [70, 45], [80, 145], [90, 325], [100, 555], [110, 905], [120, 1415], [127, 1905]];
const waitText = (v) => { const i = Math.max(1, WAITS.findIndex(([x]) => x >= v)), [[a, s], [b, t]] = [WAITS[i - 1], WAITS[i]], ms = Math.round((s + ((t - s) * (v - a)) / (b - a)) / 5) * 5; return v <= 64 ? 'Off' : `+${v - 64} (${ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`})`; };
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));

const PARTS = [0, 1].flatMap((m) => BLOCK_OF_PART.map((b) => ({ m, b, key: `${'ab'[m]}${b.toString(16)}`, hh: m ? 0x50 : 0x40 })));
const SIZE = PARTS.length * ROW, init = () => Uint8Array.from({ length: SIZE }, (_, i) => START[i % ROW]);
/** Address of a byte of a part. */
const addrOf = ({ hh, b }, k) => (k === MUTE ? [hh, 0x40 | b, 0x19] : k === DELAY ? [hh, 0x10 | b, 0x38] : [hh, 0x40 | b, 0x30 + k - USER]);
/** Where an address lies in the object, or -1. */
const placeOf = ([hh, mm, ll]) => {
  const i = PARTS.findIndex((p) => p.hh === hh && p.b === (mm & 15)), k = mm >> 4 === 4 ? (ll === 0x19 ? MUTE : ll >= 0x30 && ll <= 0x38 ? USER + ll - 0x30 : -1) : mm >> 4 === 1 && ll === 0x38 ? DELAY : -1;
  return i < 0 || k < 0 ? -1 : i * ROW + k;
};
/** Puts a message into the object; the user values are the only ones that go on over their address. */
const put = (d, addr, data) => { const at = placeOf(addr); if (at < 0) return false; const k = at % ROW; data.slice(0, k >= USER ? ROW - k : 1).forEach((v, i) => { d[at + i] = v; }); return true; };

const PARAMS = PARTS.flatMap((p, i) => {
  const one = (k, label, group, extra) => ({ key: `${p.key}_h${k}`, label, offset: i * ROW + k, section: p.key, group, min: 64, max: 127, ad: addrOf(p, k), ...extra });
  return [
    one(MUTE, 'Mute', 'Part', { min: undefined, max: undefined, options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => (d[i * ROW + MUTE] ? 0 : 1), set: (d, v) => { d[i * ROW + MUTE] = v ? 0 : 127; }, help: 'On: new notes of the part make no sound. Its level stays as it is.' }),
    one(DELAY, 'Note delay', 'Part', { format: waitText, help: 'Every note starts later. The time is approximate.' }),
    ...VALUES.map((label, n) => one(USER + n, label, 'Added to the tone settings', { min: 0, format: signed, help: `Added to ${label} on the Parts page.` })),
    one(USER_DELAY, 'More note delay', 'Added to the tone settings', { format: waitText, help: 'Added to Note delay.' }),
  ];
});
const send = (ctx, addr, data) => dt1(GS_MODEL, ctx?.deviceId ?? 0x10, addr, data);
const messages = (d, ctx) => PARTS.flatMap((p, i) => [send(ctx, addrOf(p, MUTE), [d[i * ROW]]), send(ctx, addrOf(p, DELAY), [d[i * ROW + DELAY]]), send(ctx, addrOf(p, USER), Array.from(d.subarray(i * ROW + USER, (i + 1) * ROW)))]);
const back = (d, i) => d.set(START.subarray(USER), i * ROW + USER);

/** Adds the page to the SC-8850's definition, and the settings to its demo unit. */
export function addHidden({ def, reset, gather, PARTS: ALL }) {
  const now = init(); // as last sent: the unit does not give these back
  const note = (d) => { now.set(d); return d; };
  const parts = def.objects.find((o) => o.key === 'gsParts'), { sendParam, sendAll } = parts;
  const modes = PARTS.map(({ m, b }) => ALL.find((p) => p.module === m && p.block === b && p.label === 'Part mode')), melodic = (d, i) => !modes[i].get(d);
  parts.sendParam = (p, v, d, ctx) => { const i = PARTS.findIndex((x) => x.m === p.module && x.b === p.block); if (i >= 0 && (p.label === 'Part mode' ? !v : p.label === 'Tone' && melodic(d, i))) back(now, i); return sendParam(p, v, d, ctx); };
  parts.sendAll = { ...sendAll, build: (d, ctx) => { PARTS.forEach((_p, i) => { if (melodic(d, i)) back(now, i); }); return sendAll.build(d, ctx); } };
  const isReset = (raw, same) => raw.length === same.length && raw.every((b, i) => i === 2 || b === same[i]);
  for (const o of def.objects) if (o.actions) o.actions = o.actions.map((a) => (a.label !== 'GS reset' ? a : { ...a, run: (api) => a.run({ ...api, send: (m, ...more) => { if (isReset(Array.from(m), reset({}))) { now.set(init()); api.g.loadedKeys?.delete?.('gsHidden'); } return api.send(m, ...more); } }) }));

  def.objects.push({
    key: 'gsHidden', page: 'More part settings', icon: '◐', label: 'More part settings', size: SIZE, init, params: PARAMS, cols: 2, groupInfo: { 'Added to the tone settings': { envelope: false } },
    sections: PARTS.map((p) => ({ key: p.key, label: `Part ${partName(p.m, p.b)}` })), sectionLabel: 'Part',
    note: 'The unit sends only Note delay back. The others show what the editor sent last. These settings are not in the manual. A new tone sets the added values back to 0. Only the parts of groups A and B have them here.',
    fetch: async (api) => {
      const d = Uint8Array.from(now);
      for (const [i, p] of PARTS.entries()) d[i * ROW + DELAY] = Math.max(64, (await readBlock(api.g.client, GS_MODEL, api.ctx?.deviceId ?? 0x10, addrOf(p, DELAY), 1, { timeout: 1000, retries: 1 }))[0]);
      return note(d);
    },
    sendParam: (p, v, d, ctx) => { const x = Uint8Array.from(d); if (p.set) p.set(x, v); else x[p.offset] = v; now[p.offset] = x[p.offset]; return send(ctx, p.ad, [x[p.offset]]); },
    sendAll: { label: 'Send to SC-8850', title: 'Send these settings of all 32 parts', memory: false, build: (d, ctx) => messages(note(Uint8Array.from(d)), ctx) },
    toSyx: (d, ctx) => messages(d, ctx).flat(),
    fromSyx: (msgs) => { const d = init(); let any = false; for (const m of msgs) { const p = parseDt1(m, GS_MODEL, 3); if (p?.ok && put(d, p.addr, Array.from(p.data))) any = true; } return any ? d : null; },
    toCommon: (d) => ({ kind: 'settings', extra: { hidden: Array.from(d) } }),
    fromCommon: (c, base) => ({ data: c?.extra?.hidden?.length === SIZE ? Uint8Array.from(c.extra.hidden) : Uint8Array.from(base ?? init()), report: { mapped: [], approximated: [], dropped: [] } }),
  });

  const { describe, recognise, isOwn, simulate } = def, mine = (b) => { const p = b?.[0] === 0xf0 && b[3] === GS_MODEL[0] ? parseDt1(b, GS_MODEL, 3) : null; return !!p?.ok && placeOf(p.addr) >= 0; };
  def.recognise = (b) => recognise(b) || mine(b);
  def.isOwn = (b) => isOwn(b) || mine(b);
  def.describe = (b) => describe(b) ?? (mine(b) ? 'GS more part settings' : null);
  def.simulate = () => {
    const sim = simulate(), hidden = init(), { handle } = sim;
    sim.hidden = hidden;
    sim.handle = (b) => {
      if (b[0] === 0xf0 && b[1] === 0x41 && b[2] === sim.state.device && b[3] === GS_MODEL[0]) {
        const addr = Array.from(b.slice(5, 8)), at = placeOf(addr), part = PARTS.findIndex((p) => p.hh === addr[0] && p.b === (addr[1] & 15));
        if (b[4] === 0x11 && at >= 0) return at % ROW === DELAY ? [send({ deviceId: b[2] }, addr, [hidden[at]])] : null;
        if (b[4] === 0x12) {
          if (put(hidden, addr, Array.from(b.slice(8, -2)))) return null;
          const out = handle(b), is = gather(sim.state.gs.ram, 'gsParts'), clear = (i) => { if (melodic(is, i)) back(hidden, i); };
          if (part >= 0 && addr[1] >> 4 === 1 && (!addr[2] || addr[2] === 0x15)) clear(part); // a tone, a part mode
          if (addr[0] === 0x48 || addr[0] === 0x58) PARTS.forEach((p, i) => { if (p.m === (addr[0] === 0x58 ? 1 : 0)) clear(i); }); // the parts whole
          if (isReset(Array.from(b), reset({}))) hidden.set(init());
          return out;
        }
      }
      return handle(b);
    };
    return sim;
  };
}
