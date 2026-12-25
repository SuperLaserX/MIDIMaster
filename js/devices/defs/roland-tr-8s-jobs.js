// Roland TR-8S: jobs of several steps on the unit that leave its current kit and pattern as they were. The current
// kit and pattern live in an edit buffer (docs/devices/roland-tr-8s.md "The edit buffer"): DT1 and RQ1 reach it,
// selecting another kit or pattern puts it back into memory. Checked on the unit (2026-12-14):
//   * selecting a pattern (PTN_NUM) loads it and its kit, at once, stopped or playing;
//   * selecting a kit by DT1 (KIT_NUM) changes nothing else;
//   * WRITE kit (02) selects the kit it saves and makes it the current pattern's kit (in its working copy, not saved);
//   * WRITE pattern (01) saves the current pattern's edit buffer with its own kit, and selects that kit again;
//   * with Ptn Lock ON, reselecting a pattern loads its saved version (how the saved kit of a pattern was checked).
// Each job runs inside the one-transfer queue (roland-tr-8s-mem.js serial): the callers wrap it.
//
// An RQ1 of the panel state serves as a barrier: the unit answers it after it has taken what came before (a WRITE, a
// selection), so the next step never reaches it half way.

import * as S from './roland-tr-8s-samples.js';
import * as M from './roland-tr-8s-mem.js';
import { STRUCTS } from './roland-tr-8s-map.js';
import { modelOf } from './roland-tr-models.js';

const { KIT, PTN, STP } = M;
const REF = STRUCTS.ptnCmn.fields.find(([x]) => x === 'KIT REFFERENCE'); // [name, offset, form, ...]

/** Select a kit / a pattern (panel state KIT_NUM / PTN_NUM). */
export const selectKit = (k, dev = S.DEV) => S.dt1([0x01, 0, 0, 0], [k & 127], dev);
export const selectPattern = (n, dev = S.DEV) => S.dt1([0x01, 0, 0, 1], [n & 127], dev);
/** The panel state (RQ1, inside the queue). */
export const readState = (io, dev = S.DEV) => M.readArea(io, STP, 0, { dev, inQueue: true });

/** A selection message: { what: 'kit' | 'pattern', n } or null. */
export function selection(raw) {
  const l = M.locate(raw);
  if (l?.area !== STP || l.data.length !== 1 || (l.offset !== 0 && l.offset !== 1)) return null;
  return { what: l.offset === 0 ? 'kit' : 'pattern', n: l.data[0] };
}
/** A WRITE command: { what: 'kit' | 'pattern', n } or null. */
export function writeOf(raw) {
  const p = S.parse(raw);
  if (!p || p.cmd !== 0x12 || p.addr[0] !== 0x50 || p.addr[1] !== 0 || p.addr[2] !== 0) return null;
  if (p.addr[3] !== S.CMD.writeKit && p.addr[3] !== S.CMD.writePattern) return null;
  return { what: p.addr[3] === S.CMD.writeKit ? 'kit' : 'pattern', n: p.data[0] * 128 + p.data[1] };
}

/** Pattern n's kit (KIT REFFERENCE 1-128) as the unit holds it now (RQ1 of the field: the edit buffer when current). */
export function readPatternKit(io, n, { dev = S.DEV, timeout = 1500 } = {}) {
  const size = M.size7(REF[2]);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { off(); reject(new Error(`the ${modelOf(io).name} did not answer (check that input and output are ${modelOf(io).name} CTRL)`)); }, timeout);
    const off = io.on((raw) => {
      const l = M.locate(raw);
      if (l?.area !== PTN || l.n !== n || l.offset !== REF[1] || l.data.length < size) return;
      clearTimeout(t); off();
      resolve(l.data.slice(0, size).reduce((v, x) => v * 16 + (x & 15), 0));
    });
    io.send(S.rq1(PTN.address(n, REF[1]), size, dev));
  });
}
/** Set pattern n's kit (1-128) by DT1 (the edit buffer when current). */
export function patternKitMessage(n, ref, dev = S.DEV) {
  const size = M.size7(REF[2]);
  return S.dt1(PTN.address(n, REF[1]), Array.from({ length: size }, (_, i) => (ref >> (4 * (size - 1 - i))) & 15), dev);
}

/**
 * WRITE kit k, then put back what WRITE changed: the kit that was current is selected again, and the current pattern
 * gets its own kit back (WRITE kit makes the saved kit the current pattern's kit). Resolves { was }.
 */
export async function writeKit(io, k, { dev = S.DEV } = {}) {
  const st = await readState(io, dev);
  const ref = await readPatternKit(io, st[1], { dev });
  io.send(M.writeCommand(KIT, k, dev));
  await readState(io, dev);
  await putBack(io, st, ref, dev);
  return { was: st[0], ref };
}
/** The current pattern's kit (ref) and the current kit (st: the panel state read before) as they were. */
async function putBack(io, st, ref, dev) {
  if ((await readPatternKit(io, st[1], { dev })) !== ref) { io.send(patternKitMessage(st[1], ref, dev)); await readState(io, dev); }
  const now = await readState(io, dev);
  if (now[0] !== st[0]) { io.send(selectKit(st[0], dev)); await readState(io, dev); }
}

/**
 * WRITE pattern n: the unit saves the current pattern's edit buffer (with its own kit). So the pattern is selected
 * first when it is not the current one (that loads it and its kit), written, and the pattern and kit that were
 * current are selected again.
 */
export async function writePattern(io, n, { dev = S.DEV } = {}) {
  const st = await readState(io, dev);
  const other = st[1] !== n;
  if (other) { io.send(selectPattern(n, dev)); await readState(io, dev); }
  io.send(M.writeCommand(PTN, n, dev));
  await readState(io, dev);
  if (other) { io.send(selectPattern(st[1], dev)); await readState(io, dev); }
  const now = await readState(io, dev);
  if (now[0] !== st[0]) { io.send(selectKit(st[0], dev)); await readState(io, dev); }
  return { was: { kit: st[0], pattern: st[1] } };
}

/** Where instrument i's INST TONE starts and how many bytes its tone and tone parameters take. */
function instBlock(i) {
  const at = M.structAt(KIT, 'instCommon', i).offset;
  const share = M.structAt(KIT, 'instShare', i).offset;
  return { at, length: share + STRUCTS.instShare.size - at };
}
const toneOf = (d, i) => M.getField(d, M.structAt(KIT, 'instCommon', i).offset, 'n4');

/**
 * The instruments that play tone `from`: [{ kit, inst }] from the kits' memory (block read) and the current kit's edit
 * buffer (RQ1). Resolves { changes, current, data, kits, state } (data: the current kit's 7-bit data; state: the
 * panel state).
 */
export async function findTone(io, from, { dev = S.DEV } = {}) {
  const kits = await S.readKits(io, { dev });
  const st = await readState(io, dev);
  const data = await M.readArea(io, KIT, st[0], { dev, inQueue: true });
  kits[st[0]].tones = modelOf(io).instruments.map((_, i) => toneOf(data, i));
  const changes = [];
  for (const k of kits) k.tones.forEach((t, inst) => { if (t === from) changes.push({ kit: k.index, inst, name: k.name }); });
  return { changes, current: st[0], data, kits, state: st };
}

/**
 * Replace tone `from` by `to` on every instrument that plays it, and save each kit changed (WRITE). The current kit
 * first, while it is current: its instruments get the new tone and their own tone parameters in one DT1 each (the unit
 * resets a current kit's tone parameters on a new tone, but keeps what the same message carries: checked); the other
 * kits by INST TONE alone (a sample for a sample: the unit keeps the tone parameters of a tone of the same kind, on
 * any kit; checked session 5). Then the kit that was current is selected again,
 * the current pattern gets its own kit back (each WRITE kit made the saved kit its kit), and every changed kit is read
 * back. Resolves { changes, kits: [{kit, ok}] }.
 */
export async function replaceTone(io, from, to, { dev = S.DEV, progress = null } = {}) {
  const { changes, current, data, state } = await findTone(io, from, { dev });
  const ref = changes.length ? await readPatternKit(io, state[1], { dev }) : null;
  const byKit = new Map();
  for (const c of changes) { if (!byKit.has(c.kit)) byKit.set(c.kit, []); byKit.get(c.kit).push(c.inst); }
  const order = [...byKit.keys()].sort((a, b) => (a === current ? -1 : b === current ? 1 : a - b));
  let done = 0;
  for (const k of order) {
    progress?.(done++, order.length, `Kit ${S.kitLabel(k)}`);
    if (k === current) {
      for (const i of byKit.get(k)) {
        const b = instBlock(i);
        M.setField(data, b.at, 'n4', to);
        for (const m of M.dt1For(KIT, k, data, b.at, b.length, dev)) io.send(m);
      }
    } else {
      for (const i of byKit.get(k)) io.send(S.instToneMessage(k, i, to, dev));
    }
    io.send(M.writeCommand(KIT, k, dev));
    await readState(io, dev);
  }
  if (order.length) await putBack(io, state, ref, dev);
  const out = [];
  for (const k of order) {
    let tones;
    if (k === current) {
      const d = await M.readArea(io, KIT, k, { dev, inQueue: true });
      tones = modelOf(io).instruments.map((_, i) => toneOf(d, i));
    } else tones = S.kitTones(await S.readBlock(io, S.CMD.readKits, [...S.n7(k), ...S.n7(1)], S.KIT_SIZE, { dev }), modelOf(io));
    out.push({ kit: k, ok: byKit.get(k).every((i) => tones[i] === to) });
  }
  progress?.(order.length, order.length, 'done');
  return { changes, kits: out };
}
