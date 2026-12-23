// Conversations with a unit of the K1000 family, and a demo unit. An object is asked for piece by piece, and the unit wants an
// answer to each piece of a list: the reader below gives them (def.answer sends its answers at once).

import * as C from './kurzweil-k1000-codec.js';
import { T, MASTER_ID, u16 } from './kurzweil-k1000-model.js';

const PIECE = 116;
export const inRam = (m) => m.offset === 0x5052414d; // the unit answers 'PRAM' for its own memory

/**
 * One reader for an editor. start(unit, type, {id, pick}) gives the messages that begin: with an id that object, else the list
 * of the type and then the objects pick(info) wants. feed(raw) takes every message of the unit and gives the answer to send, or
 * null; the same message fed twice in a row (by the queue and by the page) counts once.
 * job: {type, infos: [{id, size, ram, name}], objects: [{id, ram, data}], done, listed}.
 */
export function createReader() {
  const r = { job: null };
  let last = '', reply = null;
  const next = (j) => {
    if (!j.now) { j.now = j.todo.shift() ?? null; if (!j.now) { j.done = true; return null; } j.now.data = new Uint8Array(j.now.size); j.now.got = 0; }
    return C.packet(j.unit, j.seq++, C.op(C.OP.READ, j.type, j.now.id, Math.min(PIECE, j.now.size - j.now.got), j.now.got));
  };
  r.start = (unit, type, { id = null, pick = () => false } = {}) => {
    r.job = { unit, type, id, pick, infos: [], todo: [], objects: [], now: null, seq: 1, listed: false, done: false }; last = '';
    if (id === 0) { r.job.listed = true; r.job.todo = []; r.job.now = { id: 0, size: 0, first: true, got: 0, ram: true, data: null }; return [...C.opening(unit), C.packet(unit, 0, C.op(C.OP.READ, type, 0, PIECE, 0))]; } // ID 0 in a question means the list
    return [...C.opening(unit), C.packet(unit, 0, C.op(C.OP.ASK, type, id ?? 0))];
  };
  r.feed = (raw) => {
    const j = r.job; if (!j || j.done || !C.isKurz(raw) || raw[3] !== C.F.DATA) return null;
    const key = Array.from(raw).join(); if (key === last) return reply;
    const m = C.parse(raw); if (!m || (m.ok && m.type !== j.type) || (m.ok && m.op !== C.OP.INFO && m.op !== C.OP.BLOCK)) return null;
    last = key; reply = take(j, m); return reply;
  };
  function take(j, m) {
    if (!m.ok) return C.answer(j.unit, m.seq, false);
    if (m.op === C.OP.INFO && !j.listed) {
      const info = { id: m.id, size: m.size, ram: inRam(m), name: text(m.data) };
      if (m.size) j.infos.push(info);
      if (j.id !== null) { j.listed = true; if (m.size) j.todo.push(info); return next(j); }
      if (m.size) { if (j.pick(info)) j.todo.push(info); return C.answer(j.unit, m.seq); }
      j.listed = true; return next(j);
    }
    const o = j.now; if (m.op !== C.OP.BLOCK || !o || m.id !== o.id || m.offset !== o.got) return null;
    if (o.first) { o.first = false; o.size = m.data.length >= 4 ? u16(m.data, 2) + (u16(m.data, 2) & 1) : 0; o.data = new Uint8Array(o.size); }
    const part = m.data.subarray(0, o.size - o.got); o.data.set(part, o.got); o.got += part.length;
    if (o.got < o.size && part.length) return next(j);
    j.objects.push({ id: o.id, ram: o.ram, data: o.data }); j.now = null; return next(j);
  }
  return r;
}
const text = (b) => { let t = ''; for (const c of b) { if (!c) break; t += String.fromCharCode(c); } return t.trim(); };

/** Recorded pieces (op 3) as the messages that write the same objects back. */
export function piecesToObjects(msgs) {
  const out = []; let o = null;
  for (const raw of msgs) {
    const m = C.parse(Uint8Array.from(raw)); if (m?.kind !== 'data' || !m.ok || m.op !== C.OP.BLOCK) continue;
    if (!m.offset) { const n = u16(m.data, 2); o = { type: m.type, id: m.id, data: new Uint8Array(n + (n & 1)), got: 0 }; }
    if (!o || o.type !== m.type || o.id !== m.id || m.offset !== o.got) { o = null; continue; }
    const part = m.data.subarray(0, o.data.length - o.got); o.data.set(part, o.got); o.got += part.length;
    if (o.got >= o.data.length) { out.push(o); o = null; }
  }
  return out;
}

/** A demo unit: its messages are answered as the operating system answers them. rom, ram: Map 'type:id' -> bytes. */
export function demoUnit({ rom, ram, identity, nameOf, os, idAt }) {
  const st = { id: 0, ram, rom, list: null, number: 0, playing: Array(16).fill(1), hundreds: Array(16).fill(1) }, H = C.HOST;
  const at = (type, id) => ram.get(`${type}:${id}`) ?? rom.get(`${type}:${id}`) ?? null, tag = (type, id) => (ram.has(`${type}:${id}`) ? 0x5052414d : 0x53524f4d);
  const say = (data) => C.packet(H, st.number++, data, st.id), info = (type, id) => { const d = at(type, id), n = d ? nameOf(d) : ''; return say(C.op(C.OP.INFO, type, id, d?.length ?? 0, d ? tag(type, id) : 0, d ? [...n, '\0'].map((c) => c.charCodeAt(0)) : [0])); };
  const step = () => { const id = st.list.ids.shift(), { type } = st.list; if (id === undefined) { st.list = null; return [say(C.op(C.OP.INFO, type, 0, 0, 0, [0]))]; } return [info(type, id)]; };
  let part = null;
  return {
    state: st,
    handle(raw) {
      if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0, 6, 2, 7, ...identity, 0xf7]];
      if (raw[0] >> 4 === 0xc) { const c = raw[0] & 15, n = raw[1]; if (os === 2) st.playing[c] = n + 1; else if (n >= 100) st.hundreds[c] = n - 100; else st.playing[c] = idAt(st.hundreds[c] * 100 + n); return []; }
      const m = C.parse(Uint8Array.from(raw)); if (!m || m.unit !== st.id) return [];
      if (m.kind === 'answer') return st.list ? step() : [];
      if (m.kind === 'frame') { if (m.f === C.F.OPEN) { st.list = null; st.number = 0; } return m.f === C.F.READY ? [] : [C.frame(H, m.f + 1, st.id)]; }
      if (m.kind === 'command') {
        const M = ram.get(`${T.MASTER}:${MASTER_ID}`); if (os === 2 || m.cmd !== C.CMD.CHANNEL) return [];
        for (let i = 0; i + 1 < m.data.length; i += 2) if (m.data[i]) M[63 + m.data[i]] = (M[63 + m.data[i]] & 127) | (m.data[i + 1] ? 128 : 0); else M[4] = m.data[i + 1];
        return [];
      }
      const ok = C.answer(H, m.seq, m.ok, st.id); if (!m.ok) return [ok];
      const key = `${m.type}:${m.id}`;
      switch (m.op) {
        case C.OP.ASK: if (m.id) return [ok, info(m.type, m.id)]; st.list = { type: m.type, ids: [...new Set([...rom.keys(), ...ram.keys()].map((k) => k.split(':').map(Number)).filter(([t, i]) => t === m.type && i).map(([, i]) => i))].sort((a, b) => a - b) }; return [ok, ...step()];
        case C.OP.READ: { const d = at(m.type, m.id); return d ? [ok, say(C.op(C.OP.BLOCK, m.type, m.id, Math.min(m.size, d.length - m.offset), m.offset, Array.from(d.subarray(m.offset, m.offset + m.size))))] : [ok]; }
        case C.OP.NEW: part = { key, d: new Uint8Array(m.size) }; return [ok, say(C.op(C.OP.NEWED, m.type, m.id, m.size))];
        case C.OP.WRITE: if (part?.key !== key) return [ok]; if (m.size) { part.d.set(m.data.subarray(0, part.d.length - m.offset), m.offset); return [ok]; } ram.set(key, part.d); return [ok, say(C.op(C.OP.WRITTEN, m.type, m.id, ram.get(key).length))];
        case C.OP.DELETE: { // a program that plays stays; the answer tells what is under the ID now
          if (m.type !== T.PROGRAM || !st.playing.includes(m.id)) ram.delete(key);
          return [ok, say(C.op(C.OP.DELETED, m.type, m.id, at(m.type, m.id)?.length ?? 0, at(m.type, m.id) ? tag(m.type, m.id) : 0))];
        }
        default: return [ok];
      }
    },
  };
}
