// Demo mode: a KRONOS in memory that answers as Korg's MIDI implementation says. Its sounds and names are made up.
import { M, FN, MODE, OBJECT, BLOCKS_OF, plainKind, rightSize, pack } from './korg-kronos-midi.js';
import { BANKS, list, putText, text, partOffset, loadEffect, loadEngine, ENGINES, BLOCKS, isExi, PRESET_GES } from './korg-kronos-params.js';
import { presetGeParams, GE_NAMES } from './korg-m3-ge.js';
import { applyChange } from './korg-kronos.js';

const ROM = '4b4f524700000000000000004d530000', WAVES = ['Demo Piano', 'Demo Strings', 'Demo Saw', 'Demo Square', 'Demo Choir', 'Demo Organ', 'Demo Bass', 'Demo Bell'];
const HOLDS_EXI = new Set([1, 5, 18]); // the demo unit's banks of EXi programs
export function simulateKronos(init, setListInit, { protect = 0 } = {}) {
  const banks = { program: BANKS.program, combi: BANKS.combi }, st = { mode: MODE.program, protect, protect2: 0, kept: [], items: new Map(), edit: {}, msb: 0, lsb: 0, channel: 0, current: { program: [0, 0], combi: [0, 0], setlist: 0 } };
  const make = {
    program: (b, n) => {
      const x = HOLDS_EXI.has(b), d = x ? init.exi() : init.program();
      if (x) { const e = 2 + (n % (ENGINES.length - 2)); if (e !== 2) loadEngine(d, 0, e); putText(d, 0, `${ENGINES[e]} Demo ${n + 1}`); } else { putText(d, 0, `${WAVES[n % WAVES.length].slice(5)} ${Math.floor(n / WAVES.length) + 1}`); d[2792] = n % WAVES.length; }
      loadEffect(d, BLOCKS[12], 79); loadEffect(d, BLOCKS[13], 101); d[977] |= 64; d[1045] |= 64; d[2568] = n % 16; return d;
    },
    combi: (b, n) => { const d = putText(init.combi(), 0, `Demo Combi ${n + 1}`); for (let t = 0; t < 3; t++) { d[partOffset(t)] = (n + 5 * t) & 127; d[partOffset(t) + 1] = t; d[partOffset(t) + 2] = 16 | (1 << 5); } return d; },
    global: () => init.global(), kit: (_b, n) => putText(new Uint8Array(OBJECT.kit.size), 0, `Demo Kit ${n}`), wave: (_b, n) => putText(new Uint8Array(OBJECT.wave.size), 0, `Demo Wave Seq ${n}`), setlist: (_b, n) => putText(setListInit(), 0, `Demo Set List ${n}`),
  };
  const known = (k, b, n) => (k === 'program' || k === 'combi' ? banks[k].some((x) => x.id === b) && n < 128 : k === 'global' ? n === 0 : k === 'setlist' ? n < 128 : BLOCKS_OF[k]?.some((x) => n >= x.from && n < x.from + x.count) ?? false);
  const item = (k, b, n) => { const key = `${k}:${b}:${n}`; return st.items.get(key) ?? make[k](b, n); };
  const load = (k, b, n) => { st.edit[k] = Uint8Array.from(item(k, b, n)); };
  load('program', 0, 0); load('combi', 0, 0); load('setlist', 0, 0);
  const geInfo = (n) => { const d = putText(new Uint8Array(1952), 0, n < PRESET_GES ? GE_NAMES[n] : `Demo User GE ${n - PRESET_GES}`, 32), ps = n < PRESET_GES ? presetGeParams(n) : null; list(32, (i) => { const at = 32 + 60 * i, p = ps?.[i] ?? { name: `Parameter ${i + 1}`, min: 0, max: 100 }; putText(d, at, p.name, 48); for (const [o, v] of [[48, p.min], [50, p.max]]) { d[at + o] = v & 255; d[at + o + 1] = (v >> 8) & 255; } }); return d; };
  const ctx = { deviceId: 0 }, answer = (code) => [M.frame(ctx, FN.answer, code)];
  const editKind = { [MODE.program]: 'program', [MODE.combi]: 'combi', [MODE.setlist]: 'setlist' };
  function handle(raw) {
    ctx.deviceId = item('global', 0, 0)[24576] & 15;
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, ctx.deviceId, 6, 2, 0x42, 0x68, 0, 5, 0, 3, 2, 1, 0, 0xf7]];
    if (raw[0] < 0xf0) {
      if ((raw[0] & 15) !== ctx.deviceId) return null; const s = raw[0] & 0xf0;
      if (s === 0xb0 && raw[1] === 0) st.msb = raw[2]; if (s === 0xb0 && raw[1] === 32) st.lsb = raw[2];
      if (s === 0xc0) { const k = editKind[st.mode]; if (k === 'setlist') load(k, 0, st.lsb); else if (k) { const b = banks[k].find((x) => x.lsb === st.lsb && (x.msb ?? 0) === (st.msb === 63 ? 0 : st.msb)); if (b) { st.current[k] = [b.id, raw[1]]; load(k, b.id, raw[1]); } } }
      return null;
    }
    const m = M.parse(raw); if (!m || m.ch !== ctx.deviceId) return null;
    const whole = (kind, b, n) => { const k = plainKind(kind), d = item(k, b, n); return kind === k ? d : putText(new Uint8Array(24), 0, text(d)); };
    switch (m.fn) {
      case FN.modeRequest: return [M.frame(ctx, FN.mode, st.mode, 0, 0, st.protect, st.protect2)];
      case FN.setMode: if (![0, 2, 4, 6, 7, 8, 9].includes(m.mode)) return answer(6); st.mode = m.mode; return [...answer(0), M.setMode(ctx, m.mode)];
      case FN.typesRequest: { const bits = [HOLDS_EXI.has(0) ? 1 : isExi(st.edit.program) ? 1 : 0, ...BANKS.program.filter((b) => !b.rom).map((b) => (HOLDS_EXI.has(b.id) ? 1 : 0))]; return [M.frame(ctx, FN.types, bits.length, list(3, (i) => bits.slice(7 * i, 7 * i + 7).reduce((a, x, k) => a | (x << k), 0)))]; }
      case FN.sampleRequest: {
        const kind = raw[5], bank = raw.slice(6, 25), id = Array.from(M.parse([...raw.slice(0, 4), FN.samples, kind, ...bank, 0, 0, 0, 0, 0xf7]).bank, (x) => x.toString(16).padStart(2, '0')).join('');
        const d = kind === 0 ? [ROM.match(/../g).map((x) => parseInt(x, 16)), 0, ...['ROM', 'ROM'].map((s) => list(80, (i) => s.charCodeAt(i) || 0))].flat() : kind <= 4 && id === ROM ? WAVES.flatMap((w, i) => [0, i, ...putText(new Uint8Array(24), 0, w), 1]) : null;
        if (!d) return answer(4); const p = pack(d); return [M.frame(ctx, FN.samples, kind, Array.from(bank), (p.length >> 21) & 127, (p.length >> 14) & 127, (p.length >> 7) & 127, p.length & 127, p)];
      }
      case FN.editRequest: return st.edit[m.kind] ? [M.edit(ctx, m.kind, st.edit[m.kind])] : answer(4);
      case FN.edit: if (!st.edit[m.kind]) return answer(4); if (editKind[st.mode] !== m.kind) return answer(1); if (!rightSize(m.kind, m.data.length)) return answer(3); st.edit[m.kind] = Uint8Array.from(m.data); return answer(0);
      case FN.request: if (m.kind === 'ge') return m.n < 3584 ? [M.data(ctx, 'ge', 0, m.n, geInfo(m.n))] : answer(4); return m.kind && known(plainKind(m.kind), m.bank, m.n) ? [M.data(ctx, m.kind, m.bank, m.n, whole(m.kind, m.bank, m.n))] : answer(4);
      case FN.bank: {
        const k = m.kind && plainKind(m.kind); if (!k || k === 'ge' || m.bank < 0) return answer(4);
        const block = BLOCKS_OF[k]?.find((x) => x.code === m.code), all = block ? list(block.count, (i) => block.from + i) : list(k === 'global' ? 1 : 128, (i) => i); return all.map((n) => M.data(ctx, m.kind, m.bank, n, whole(m.kind, m.bank, n)));
      }
      case FN.data: {
        if (!m.kind || !known(m.kind, m.bank, m.n)) return answer(4); if (!rightSize(m.kind, m.data.length)) return answer(3);
        const bit = { program: 1, combi: 2, kit: 8, wave: 16 }[m.kind] ?? 0; if (st.protect & bit) return answer(65); if (m.kind === 'program' && HOLDS_EXI.has(m.bank) !== isExi(m.data)) return answer(64);
        st.items.set(`${m.kind}:${m.bank}:${m.n}`, Uint8Array.from(m.data)); return answer(0);
      }
      case FN.keep: if (!m.kind || m.bank < 0) return answer(4); st.kept.push([m.kind, m.bank]); return answer(0);
      case FN.param: case FN.binary: case FN.karma: case FN.drum: {
        const k = editKind[st.mode] ?? (st.mode === MODE.global ? 'global' : null); if (!k) return null;
        if (k === 'setlist') { (st.changes ??= []).push([m.ids, m.value]); return null; }
        const now = k === 'global' ? item('global', 0, 0) : st.edit[k], page = k === 'program' && isExi(now) ? 'exi' : k, d = applyChange(page, now, m);
        if (!d) return answer(2); if (k === 'global') st.items.set('global:0:0', d); else st.edit[k] = d; return null;
      }
      default: return null;
    }
  }
  return { state: st, handle };
}
