// Roland JV-30 and JV-35 / JV-50: 16-part GS synthesizers, from their owner's manuals (fromDocs, docs/devices/roland-jv30.md). What plays goes over
// GS (model 42h, roland-gs.js); the user memory goes over model 4Dh as bulk data, whose format the manuals do not give: kept whole in the dump.
//   20 00 00  8 performances x 548   28 00 00  the performance playing   30 00 00  all user tones   38 00 00  9 user drum sets x 1024 (all in half bytes)
//   50 / 58 / 60 / 68 00 00  the same of the JV-35's expansion board
import { dt1, rq1, parseDt1, addrToInt, intToAddr } from '../../core/midi/roland.js';
import * as SC_DATA from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';

export const USER_MODEL = [0x4d], PERFORMANCE = 548, DRUM_SET = 1024;
const dev = (ctx) => ctx?.deviceId ?? 0x10, A = (h) => addrToInt([h, 0, 0]);

/** cfg: soundCanvas's id, name, options, coverage, unitSetup; tones, notes (lists by program), areas of the user memory: [label, address, size of one, how many, only with the expansion board] */
export function jvGs({ tones, kits, areas, ...cfg }) {
  const N = cfg.name, base = SC_DATA.UNITS.sc55, notes = kits.map((k) => k[2]);
  // a kit's own values are not in the manuals: the maps start with plain ones and are read again after a kit is chosen
  const pools = { ...SC_DATA, TONES: [tones], NOTES: notes };
  const SC = soundCanvas({ generation: 1, ...cfg, pools, data: { ...base, tones: 0, ident: '', kits: kits.map(([pc, name], i) => [pc, name, i, base.kits.find((k) => k[0] === pc)[3]]) }, ident: /^$/, options: { voiceLimit: false, portamentoCC: false, bendMin: 0x40, ...cfg.options } });
  const { def: gs, GS } = SC;

  // ------------------------------------------------------------------ the user memory
  const PLACES = areas.flatMap(([label, at, size, count, exp]) => Array.from({ length: count }, (_, i) => ({ label: count > 1 ? `${label} ${i + 1}` : label, at: at + i * size, size, exp: !!exp })));
  const placeOf = (raw) => { const p = parseDt1(raw, USER_MODEL, 3); if (!p?.ok || !p.data.length) return null; const at = addrToInt(p.addr), x = PLACES.find((q) => at >= q.at && at + p.data.length <= q.at + q.size); return x ? { x, at: at - x.at, data: p.data } : null; };
  const isUser = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === USER_MODEL[0], isAsk = (raw) => isUser(raw) && raw[4] === 0x11;
  const ask = (x, ctx) => rq1(USER_MODEL, dev(ctx), intToAddr(x.at, 3), x.size);
  const whole = (x, msgs) => { const have = new Uint8Array(x.size); for (const m of msgs) { const p = placeOf(m); if (p?.x === x) have.fill(1, p.at, p.at + p.data.length); } return have.every(Boolean); };

  const LEAVE = {
    label: 'Leave GS mode', title: 'Back to performance 1', sends: true,
    run: async (api) => { if (!(await api.confirm('Leave GS mode', `The ${N} goes to performance 1. The settings of these pages are lost on the unit.`, 'Leave'))) return false; api.send(dt1([0x42], dev(api.ctx), [0x40, 0, 0x7f], [0x7f])); return true; },
  };
  const objects = gs.objects.map((o) => {
    const x = { ...o, sendAll: { ...o.sendAll, memory: false }, actions: [...o.actions, LEAVE] };
    if (o.key === 'gsSystem') { for (const k of ['nameField', 'name', 'setName']) delete x[k]; x.params = o.params.map((p) => (p.key === 'sys20' ? { ...p, hidden: true, readOnly: true } : p)); }
    if (o.key === 'gsDrums') x.kit = { ...o.kit, actions: o.kit.actions.map((a) => ({
      ...a, title: 'Choose this kit again: the unit loads its own values, and the page reads them',
      run: async (api, m) => {
        const parts = api.g.objectData?.gsParts ?? GS.partsDefaults(), b = Array.from({ length: 16 }, (_, i) => i).find((i) => ((parts[i * 112 + 5] >> 4) & 7) === (m ? 5 : 3));
        if (b === undefined) throw new Error('No part plays this map.');
        await api.g.client.send(dt1([0x42], dev(api.ctx), [0x40, 0x10 | b, 0], [parts[b * 112], parts[b * 112 + 1]]));
        await new Promise((r) => setTimeout(r, 300)); api.setData(await o.fetch(api));
      },
    })) };
    return x;
  });

  function simulate() {
    const u = gs.simulate(), mem = new Map(PLACES.filter((x) => !x.exp).map((x, k) => [x.at, Uint8Array.from({ length: x.size }, (_, i) => (i * 5 + k) & 15)]));
    u.state.user = mem;
    return { state: u.state, handle(b) {
      if (!isUser(b)) return u.handle(b); if (b[2] !== u.state.device) return null;
      if (b[4] === 0x12) { const p = placeOf(b); if (p && mem.has(p.x.at)) mem.get(p.x.at).set(p.data, p.at); return null; }
      const at = addrToInt(Array.from(b.slice(5, 8))), size = addrToInt(Array.from(b.slice(8, 11))), x = PLACES.find((q) => q.at === at && q.size === size), d = x && mem.get(at); if (!d) return null;
      return Array.from({ length: Math.ceil(size / 128) }, (_, i) => dt1(USER_MODEL, u.state.device, intToAddr(at + 128 * i, 3), d.slice(128 * i, 128 * i + 128)));
    } };
  }
  const { probe: _probe, ...rest } = gs, group = (x) => x.label.replace(/ \d+$/, (n) => (x.size === DRUM_SET || /erformance/.test(x.label) ? '' : n));
  const def = {
    ...rest, fromDocs: true, simulate, objects,
    recognise: (raw) => gs.recognise(raw) || !!placeOf(raw), isOwn: (raw) => gs.isOwn(raw) || !!placeOf(raw), isRequest: (raw) => gs.isRequest(raw) || isAsk(raw),
    describe: (raw) => { if (!isUser(raw)) return gs.describe(raw); const p = placeOf(raw); return p ? `${N} ${p.x.label.toLowerCase()}` : isAsk(raw) ? `${N} request` : null; },
    libraryItems: (msgs) => [...gs.libraryItems(msgs.filter((m) => !isUser(m))).map((x) => (x.object === 'gsSystem' ? { ...x, name: '' } : x)), ...PLACES.flatMap((x) => { const own = msgs.filter((m) => placeOf(m)?.x === x); return own.length ? [{ key: `user${x.at}`, label: whole(x, own) ? x.label : `${x.label} (incomplete)`, name: '', object: null, msgs: own }] : []; })],
    fullDump: [...gs.fullDump, ...PLACES.map((x) => ({ gap: 60, retry: x.exp ? 0 : 1, timeout: 3000, label: x.label, bytes: (ctx) => ask(x, ctx), accept: (raw) => placeOf(raw)?.x === x, expect: (got) => whole(x, got), silentOk: x.exp, seconds: Math.max(0.3, x.size / 2600), group: group(x), entry: group(x) }))],
    requests: [...gs.requests, { label: 'Performance 1', bytes: (ctx) => ask(PLACES[0], ctx) }],
  };
  return { def, GS, _test: { PLACES, placeOf, ask, whole } };
}
export const AREAS = (tonesSize) => [['Performance', A(0x20), PERFORMANCE, 8], ['Performance playing', A(0x28), PERFORMANCE, 1], ['User tones', A(0x30), tonesSize, 1], ['User drum set', A(0x38), DRUM_SET, 9]];
export const EXPANSION = [['Expansion performance', A(0x50), 5 * 128 + 100, 8, true], ['Expansion performance playing', A(0x58), 5 * 128 + 100, 1, true], ['Expansion user tones', A(0x60), 5120, 1, true], ['Expansion user drum set', A(0x68), DRUM_SET, 8, true]];
/** A drum kit from the standard one: changes as [note, name]. */
export const kitOf = (list, changes) => { const m = new Map(list); for (const [n, name] of changes) m.set(n, name); return [...m].sort((a, b) => a[0] - b[0]); };
export const setupOf = (sysex) => { const where = 'MASTER lit, MIDI, PARAMETER buttons'; return [
  { name: sysex, value: 'ON', where, need: 'everything this editor reads and sends.', required: true }, { name: 'Device ID Number', value: '17', where, need: 'everything this editor reads and sends.', required: true, more: '17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
  { name: 'GS Reset Receive Switch', value: 'ON', where, need: 'the GS reset button.' }, { name: 'Tone Change Receive Switch', value: 'ON', where, need: 'program changes from a keyboard or the computer.' },
]; };
