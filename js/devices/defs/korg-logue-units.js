// User units (own oscillators and effects of the logue SDK) read from a unit, saved as files, loaded from files. One module for every Korg that takes them.
// Messages and head of a unit: korg-prologue-units.js. logueUnits(T) makes the functions for one unit; T says what differs:
//   name; product: its model byte; platform: its word in a file; mark: its number in a unit's head; file: the ending of its files; message(channel, fn, ...x);
//   params(unit): how it shows an oscillator's settings; inTurn: one exchange after the other; tries: how often it is read back at most: a reading can be damaged (below), or the store is not written yet;
// The check sum a unit sends is not the CRC-32 of its content (read on an NTS-1 1.20: all 35 slots; the prologue's program), so a unit is read
// until two readings are the same. Damage is real: an NTS-1 on USB lost 3 bytes of a unit (one USB-MIDI packet) in 1 of 192 readings.
// Checks: the programs of the NTS-1 1.20 (0x0802AC40) and the prologue 2.10 (0x080145EC), the same in both.
//   4A module slot, size (4), check sum (4), unit, packed 7 in 8 -> 23 done, 24 busy, 26 + n refused. What a unit sends has one more byte, 0,
//   after the slot: its own message does not go back as it is.
// They make their own check sum and do not compare the one sent. They call the functions a unit names from byte 16 of its code, for effects without
// any check: a faulty unit stops them. So the editor checks everything first.
import { zipBytes } from '../../core/disk/zipwrite.js';
import { readZip, isZip } from '../../core/disk/zip.js';
import { BytesSource } from '../../core/disk/source.js';
import { pack, unpack } from './korg-ms2000.js';
import { ASK, ANSWER, KINDS, answerOf, headOf, paramsOf, readUnits, unitsOf } from './korg-prologue-units.js';

export const LOAD = 0x4a, DONE = 0x23, BUSY = 0x24;
// REST: zeros after the code, as in every unit that Korg's software loaded (35 of 35 read from an NTS-1)
const HEAD = 0x400, REST = 132, MODULES = { 1: 'modfx', 2: 'delfx', 3: 'revfx', 4: 'osc' }, upTo = (n) => Array.from({ length: n }, (_, i) => i);
// for each module: bytes of code and data once loaded, bytes of a whole unit
const ROOM = { 1: [0x1800, 0x1ff4], 2: [0x3000, 0x3ff0], 3: [0x3000, 0x3ff0], 4: [0x8000, 0x8ff0] };
// where a module's code runs, its first four letters, and how many functions follow at byte 16
const CODE = { 1: [0x20017800, 'UMOD', 5], 2: [0x20019000, 'UDEL', 5], 3: [0x20019000, 'UREV', 5], 4: [0x20000000, 'UOSC', 7] };
const u32 = (d, o) => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0, le32 = (v) => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24], s8 = (v) => (v << 24) >> 24;
export const crc32 = (d) => { let c = ~0; for (const b of d) { c ^= b; for (let i = 0; i < 8; i++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
export const kindOf = (module) => Object.keys(KINDS).find((k) => KINDS[k].module === module);
export const slotLabel = (module, slot) => `${{ osc: 'Oscillator', mod: 'Mod effect', delay: 'Delay', reverb: 'Reverb' }[kindOf(module)]} ${slot + 1}`;
const nameOf = (u) => headOf(u).name, clean = (t) => t.replace(/["*/:<>?\\|]/g, '_').trim() || 'unit', version = (u, o) => `${u[o + 2]}.${u[o + 1]}-${u[o]}`;
const three = (t) => { const m = /^(\d+)\.(\d+)-(\d+)$/.exec(String(t)); if (!m) throw new Error(`Not a version: ${t}`); return [Number(m[3]) & 255, Number(m[2]) & 255, Number(m[1]) & 255, 0]; };
const text = (u, o, n) => { const l = [...u.subarray(o, o + n)], end = l.indexOf(0); return String.fromCharCode(...(end < 0 ? l : l.slice(0, end))).trim(); }, pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
/** The words for the platforms in a file. */
const FOR = { prologue: 'the prologue', 'minilogue-xd': 'the minilogue xd', 'nutekt-digital': 'the NTS-1' };
/** The check sum that the ZIP archive holds for an entry: in its directory, 16 bytes from the start of the entry's record. */
const sumOf = (d, e) => { for (let i = d.length - 46; i >= 0; i--) if (u32(d, i) === 0x02014b50 && u32(d, i + 42) === e.local) return u32(d, i + 16); return null; };
const WHY = { 0x24: 'it is busy', 0x27: 'the unit is too big', 0x29: 'it is for another kind of slot', 0x2a: 'it needs another system', 0x2b: 'its code is too big', 0x2e: 'a setting has no valid range', 0x2f: 'it could not write it' };
/** Where the old unit was kept before a load, for the questions and errors. */
export const keptText = (kept, name) => (kept === 'library' ? `${name} is kept in the Head Library.` : `A copy of ${name} was saved as a file.`), keptWhere = (kept) => (kept === 'library' ? 'from the library' : 'from its saved file');
const equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);

/** T: see above. -> { readNames, readUnit, fileOf, unitOf, refused, loadMessage, loadUnit } */
export function logueUnits(T) {
  const { name: NAME, product: PRODUCT, platform: PLATFORM, mark, file: FILE, message, params = paramsOf, inTurn = (run) => run(), tries = 3 } = T;
  const asker = (g) => async (_api, bytes, fn, module, slot, timeout) => {
    const match = (_m, raw) => !!answerOf(raw, PRODUCT, fn, module, slot), r = await g.client.request(bytes, { timeout, match }); return answerOf(Uint8Array.from(r.raw ?? r), PRODUCT, fn, module, slot);
  };
  /** The names of all slots, kept in the settings of the device. */
  async function readNames(g, channel) {
    try { const found = await inTurn(() => readUnits({ g }, { ask: asker(g), message: (fn, ...x) => message(channel, fn, ...x), params })); if (found) g.host.device.update({ logueUnits: found }); return found; } finally { g.setBusy?.(0); }
  }
  async function readOnce(g, channel, module, slot) {
    const a = await inTurn(() => asker(g)(null, message(channel, ASK.unit, module, slot), ANSWER.unit, module, slot, 25000)); if (a.empty || a.data.length < 8) return null;
    const size = u32(a.data, 0); if (!size) return null; const unit = a.data.slice(8, 8 + size);
    if (unit.length !== size) throw partly(module, slot);
    return unit;
  }
  const partly = (module, slot) => Object.assign(new Error(`${slotLabel(module, slot)} did not arrive whole. Read it again.`), { partly: true });
  /** One whole unit as it lies in the unit; null: the slot is empty. Two readings must be the same; three at most, else an error. */
  async function readUnit(g, channel, module, slot) {
    const seen = [];
    for (let n = 0; n < 3; n++) {
      let u; try { u = await readOnce(g, channel, module, slot); } catch (err) { if (!err.partly) throw err; continue; }
      if (!u && !n) return null; if (u && seen.some((x) => equal(x, u))) return u; seen.push(u);
    }
    throw partly(module, slot);
  }

  /** A unit as a file: Korg's own form (manifest.json and payload.bin), and unit.bin, the unit byte for byte. */
  function fileOf(u) {
    const dir = clean(nameOf(u)), n = Math.min(6, u[32]), json = {
      header: {
        platform: PLATFORM, module: MODULES[u[0] & 127], api: version(u, 2), dev_id: u32(u, 6), prg_id: u32(u, 10), version: version(u, 14), name: nameOf(u), num_param: n,
        params: upTo(n).map((i) => { const o = 36 + 16 * i; return [text(u, o + 3, 13), s8(u[o]), s8(u[o + 1]), u[o + 2] === 2 ? '' : '%']; }),
      },
    };
    return { name: dir + FILE, bytes: zipBytes([{ name: `${dir}/manifest.json`, bytes: new TextEncoder().encode(JSON.stringify(json, null, 2)) }, { name: `${dir}/payload.bin`, bytes: u.slice(HEAD, HEAD + u32(u, HEAD - 4)) }, { name: `${dir}/unit.bin`, bytes: u }]) };
  }
  /** The unit in a file: unit.bin when it is there (saved here), else made from the manifest and the payload. Refused: a platform that this instrument does not take (PLACES in core/mainlib/logue-units.js, as in the library), a damaged file. */
  async function unitOf(bytes) {
    if (!isZip(bytes)) throw new Error('Not a user unit file.');
    const damaged = () => new Error('The file is damaged.'), zip = await readZip(new BytesSource(bytes));
    const get = async (n) => { const e = zip.entries.find((x) => x.name.split('/').pop() === n); if (!e) return null; let d; try { d = await zip.read(e); } catch { throw damaged(); } if (d.length !== e.size || crc32(d) !== sumOf(bytes, e)) throw damaged(); return d; };
    const [m, code, whole] = [await get('manifest.json'), await get('payload.bin'), await get('unit.bin')]; if (!m || !code) throw new Error('Not a user unit file: its manifest or payload is missing.');
    let x; try { x = JSON.parse(new TextDecoder().decode(m)).header; } catch { throw damaged(); } x ??= {};
    const { PLACES, takesPlatform } = await import('../../core/mainlib/logue-units.js');
    if (!takesPlatform(PLATFORM, x.platform)) throw new Error(`This file is for ${FOR[x.platform] ?? 'another unit'}, not for the ${NAME}.`);
    if (whole) return whole;
    const u = new Uint8Array(HEAD + code.length + REST), module = Number(Object.keys(MODULES).find((k) => MODULES[k] === x.module)), letters = (t, n) => upTo(n).map((i) => String(t).charCodeAt(i) & 127 || 0);
    if (!module) throw new Error(`Not a unit for the ${NAME}.`); if ((x.params ?? []).length > 6 || (x.num_param ?? 0) > 6) throw new Error('The file is damaged: too many settings.');
    u.set([module, PLACES[x.platform].mark, ...three(x.api), ...le32(Number(x.dev_id) || 0), ...le32(Number(x.prg_id) || 0), ...three(x.version)]); u.set(letters(x.name, 13), 18);
    const ps = module === 4 ? x.params ?? [] : []; u[32] = ps.length; ps.slice(0, 6).forEach(([n, lo, hi, type], i) => { u.set([lo & 255, hi & 255, type === '%' ? (lo < 0 ? 1 : 0) : 2, ...letters(n, 12)], 36 + 16 * i); });
    u.set(le32(code.length), HEAD - 4); u.set(code, HEAD); return u;
  }

  /** Why this must not go into a slot of a module: a text, or null. The checks of its program, that the code is all there, and that its functions lie in it. */
  function refused(u, module) {
    if (!u || u.length < HEAD) return 'The file is too short for a user unit.';
    if (u[0] !== module) return `This is ${MODULES[u[0]] ? `a unit for ${KINDS[kindOf(u[0])].label}` : 'not a user unit'}.`;
    if (u[1] < 1 || u[1] > 3) return `It is not made for the ${NAME}.`;
    if (u[4] !== 1 || u[3] > 1) return `It needs a newer system in the ${NAME}.`;
    const [code, whole] = ROOM[module], size = u32(u, HEAD - 4); if (u.length > whole || size > code) return 'It is too big for this slot.';
    const rest = u.length - HEAD - size; if (rest < 0 || rest > REST || u.subarray(HEAD + size).some((b) => b)) return 'The file is damaged: its length is wrong.';
    const n = u32(u, 32); if (n > 6) return 'The file is damaged: too many settings.';
    if (upTo(n).some((i) => { const o = 36 + 16 * i; return s8(u[o]) < -100 || s8(u[o + 1]) > 100 || s8(u[o]) > s8(u[o + 1]) || u[o + 2] > 2; })) return 'The file is damaged: a setting has no valid range.';
    const [base, letters, count] = CODE[module], at = (i) => u32(u, HEAD + 16 + 4 * i);
    if (size < 16 + 4 * count || [...letters].some((c, i) => u[HEAD + i] !== c.charCodeAt(0))) return `Its code is not that of ${KINDS[kindOf(module)].label}.`;
    if (upTo(count).some((i) => !(at(i) & 1) || at(i) < base + 16 + 4 * count || at(i) >= base + size)) return `Its code cannot run in the ${NAME}.`;
    return null;
  }
  const loadMessage = (channel, module, slot, u) => message(channel, LOAD, module, slot, ...pack(Uint8Array.from([...le32(u.length), ...le32(crc32(u)), ...u])));
  /**
   * Loads a unit: checks the file, reads what is in the slot and hands it to keep(old), asks, writes, reads back. keep returns 'library'
   * when the Head Library holds the old unit now, else it was saved as a file (the texts say which).
   * -> { loaded, old }; { loaded: false } when the answer is no.
   * "loaded" only when the unit read back is the one sent. If not, the old unit goes back at once, and the error says
   * whether the slot is safe to select.
   */
  async function loadUnit(g, channel, module, slot, u, { ask, keep }) {
    const no = refused(u, module); if (no) throw new Error(no);
    if (!(slot >= 0 && slot < KINDS[kindOf(module)].slots)) throw new Error('No such slot.');
    const old = await readUnit(g, channel, module, slot), kept = old ? await keep(old) : null;
    if (!await ask(old ? `This replaces ${nameOf(old)} in ${slotLabel(module, slot)} with ${nameOf(u)}. ${keptText(kept, nameOf(old))}` : `This loads ${nameOf(u)} into ${slotLabel(module, slot)}, which is empty.`)) return { loaded: false, old };
    const write = async (x) => {
      const r = await inTurn(() => g.client.request(loadMessage(channel, module, slot, x), { timeout: 30000, match: (_m, raw) => raw[0] === 0xf0 && raw[5] === PRODUCT && raw[6] >= DONE && raw[6] <= 0x2f && raw.length === 8 })), a = (r.raw ?? r)[6];
      if (a !== DONE) throw new Error(`The ${NAME} did not take it: ${WHY[a] ?? `answer ${a.toString(16)}`}.`);
      // one reading that is the unit sent proves the load; a cut or different one alone does not prove a bad load
      for (let k = 1; ; k++) {
        let now; try { now = await readOnce(g, channel, module, slot); } catch (err) { if (!err.partly) throw err; }
        if (equal(now, x)) return; if (k >= tries) throw new Error('What it read back is not what was sent.'); await pause(tries > 3 ? 700 : 100);
      }
    };
    const place = slotLabel(module, slot), dont = `Do not select ${place} on the ${NAME}`;
    try { await write(u); } catch (err) {
      // the slot can now hold a damaged unit: what is in it says what to do
      let now; try { now = await readUnit(g, channel, module, slot); } catch { now = undefined; }
      if (now !== undefined && (equal(now, old) || !now && !old)) throw new Error(`${err.message} The slot is as it was.`);
      if (!old) throw new Error(`${err.message} ${dont}: it can hold a damaged unit. Load a unit into it again.`);
      try { await write(old); } catch { throw new Error(`${err.message} The old unit could not be put back. ${dont}: load ${nameOf(old)} ${keptWhere(kept)} first.`); }
      throw new Error(`${err.message} The old unit is back in ${place}.`);
    }
    return { loaded: true, old };
  }
  return { ...T, KINDS, unitsOf, headOf, readNames, readUnit, fileOf, unitOf, refused, loadMessage, loadUnit };
}
/** The page User units as an editor lists it. wayOut: what to do when a faulty unit stops this one. */
export const unitsEntry = (U, wayOut) => ({
  key: 'units', label: 'User units', icon: '▦',
  view: (root, g) => {
    let v = null, gone = false; import('./korg-logue-page.js').then((m) => { if (!gone) v = m.unitsPage(root, g, U, wayOut); }).catch((err) => g.error?.(err, 'User units'));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  },
});

// ---------------------------------------------------------------- demo mode
/** A unit that is all head and a little of nothing: it passes the checks, and its functions return at once. */
export function demoUnit(module, name, params = [], code = 64, mark = 3) {
  const d = new Uint8Array(HEAD + code + REST), text = (t, n) => upTo(n).map((i) => t.charCodeAt(i) || 0); d.set([module, mark, 0, 1, 1, 0]); d.set([0, 0, 1], 14); d.set(text(name, 13), 18); d[32] = params.length;
  params.forEach(([l, lo, hi, kind], i) => d.set([lo & 255, hi & 255, kind, ...text(l, 12)], 36 + 16 * i)); d.set(le32(code), HEAD - 4);
  const [base, letters, n] = CODE[module]; for (let i = 48; i < code; i++) d[HEAD + i] = i & 1 ? 0x47 : 0x70; // bx lr
  d.set([...text(letters, 4), 0, 1, 1, 0, mark, 0, 0, 0, 0, 0, 0, 0], HEAD); upTo(8).forEach((i) => d.set(le32(i < n ? base + 49 : 0), HEAD + 16 + 4 * i)); return d;
}
/** The slots of a simulated unit: { units, handle(bytes): the answers, or null for another message }. size: bytes it gives of a unit's head. */
export function simulatedUnits(T, channel, size) {
  const at = T.mark, units = new Map([['4.0', demoUnit(4, 'Demo Waves', [['Fold', 0, 100, 0], ['Spread', -50, 50, 1], ['Table', 0, 7, 2]], 64, at)], ['4.2', demoUnit(4, 'Demo Strings', [['Damping', 0, 100, 0]], 64, at)], ['1.0', demoUnit(1, 'Demo Chopper', [], 64, at)], ['2.1', demoUnit(2, 'Demo Echo', [], 64, at)], ['3.0', demoUnit(3, 'Demo Hall', [], 64, at)]]);
  const answer = (...x) => [T.message(channel(), ...x)], { refused } = logueUnits(T);
  return {
    units,
    handle(b) {
      const [fn, m, s] = [b[6], b[7], b[8]], kind = kindOf(m), u = units.get(`${m}.${s}`);
      if (fn === ASK.slot) return u ? answer(ANSWER.slot, m, s, 0, ...pack(u.slice(0, size))) : answer(ANSWER.slot, m, s);
      if (fn === ASK.unit) return u ? answer(ANSWER.unit, m, s, 0, ...pack([...le32(u.length), ...le32(0xc354f1fc), ...u])) : answer(ANSWER.unit, m, s);
      if (fn !== LOAD) return null;
      const d = unpack(b.slice(9, -1)), x = d.slice(8, 8 + (d[0] | d[1] << 8)); if (!kind) return answer(0x2c); if (s >= KINDS[kind].slots) return answer(0x2d); if (refused(x, m)) return answer(0x29); units.set(`${m}.${s}`, Uint8Array.from(x)); return answer(DONE);
    },
  };
}
export { KINDS, unitsOf, headOf };
