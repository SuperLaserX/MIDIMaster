// The disk samplers' side of the messages, for demo mode and the tests: two instruments with layers and wavesamples of our own.
import { CMD, command, dataMessage, param, parse, isEps, isHeader, answer } from './ensoniq-eps-protocol.js';

/** T: the unit's first values; effect: a record for the bank, or none; effects: it takes one all the same; loads: the first block message waits for the OS disk;
 *  openTable: table messages reach the table open on the unit (state.open), or the instrument itself where it lacks that number. */
export function samplerSim({ P, T: { initWave, initLayer, initInstrument, initTable }, effect = null, effects = false, loads = false, openTable = false }) {
  const st = { inst: new Map(), effect, cold: loads, open: 0, params: new Map(), wait: null, coming: null, sys: 1 };
  const WAVES = ['PIANO LOW', 'PIANO MID', 'PIANO HIGH', 'STRINGS C3', 'STRINGS C5'], S = P.systemParams(), TR = P.trackParams(), LISTED = [P.waveParams(), P.layerParams(), P.instrumentParams()].map((l) => l.filter((p) => p.cmd));
  for (const [i, name] of [[0, 'DEMO PIANO'], [1, 'DEMO STRINGS']]) {
    const waves = new Map(), layers = new Map(), d = initInstrument(name);
    WAVES.filter((n) => name.includes(n.split(' ')[0])).forEach((n, k) => { const x = initWave(n); x[0xa0] = 48 + 12 * k; x[0xb2] = 110 + 10 * k; waves.set(k + 1, x); });
    layers.set(0, P.setMap(initLayer('LAYER 1'), [...waves.keys()].map((w, k, all) => [k === all.length - 1 ? P.KEYS - 1 : 29 * (k + 1), w]))); if (i) layers.set(1, initLayer('OCTAVE'));
    for (const l of layers.keys()) d[0x5a + 4 * l + 2] = 0x90 + l; for (const w of waves.keys()) d[0x7a + 4 * w + 3] = 0x9f + w;
    const tables = new Map(); if (!i) { const x = initTable('DEMO STRETCH'); for (let k = 0; k < P.KEYS; k++) P.setPitch(x, k, ((P.FIRST_KEY + k) << 9) + 4 * Math.round((k - 39) / 3)); tables.set(0, x); d[0x3a + 2] = 0xc2; layers.get(0)[0x22] = 2; }
    st.inst.set(i, { d, layers, waves, tables, own: new Map([...waves.keys()].map((w) => [w, i && w === 2 ? 1 : 0])) }); // STRINGS C5 belongs to layer 2
  }
  for (const p of S) st.params.set(`0/${p.cmd}`, { enterKey: 60, sysex: 1, tempo: 120, touch: 5, bend: 2, clickNotes: 2 }[p.key] ?? 0);
  for (const p of TR) st.params.set(`${p.track}/${p.cmd}`, { 1: 127, 2: p.options ? 0 : 0x80, 6: p.track }[p.cmd[1]] ?? 0);
  st.chosen = 0; st.patch = 0; const MODES = P.instrumentParams().some((p) => p.key === 'patchMode');
  const ok = (ch, e = 0) => command(ch, CMD.answer, e), BLOCKS = [CMD.getInstrument, CMD.getLayer, CMD.getWave, CMD.getTable, CMD.putInstrument, CMD.putLayer, CMD.putWave, CMD.putTable, CMD.putEffect];
  return {
    state: st,
    handle(raw) {
      if (st.cold && BLOCKS.includes(parse(raw)?.cmd)) { st.cold = false; return [ok(raw[3], 1), ...this.handle(raw)]; }
      if (!MODES && raw[0] >> 4 === 0xb && raw[1] === 70) st.patch = raw[2] >> 5;
      const b = Uint8Array.from(raw); if (!isEps(b)) return b[0] === 0xf0 ? null : [];
      const p = parse(b), ch = b[3]; if (!p) return [];
      if (p.data) { const c = st.coming; st.coming = null; if (!c) return [ok(ch, 0x17)]; return [ok(ch, c(p.data) === false ? 0x17 : 0)]; }
      const [i, l, w, n] = p.words, I = st.inst.get(i), a = answer(p);
      if (a !== null) { const m = st.wait; st.wait = null; return m && !a ? [m] : []; }
      const give = (head, d) => { st.wait = dataMessage(ch, d); return [ok(ch), head]; }, take = (f) => { st.coming = f; return [ok(ch)]; };
      if (effect && p.cmd === CMD.getEffect) return give(command(ch, CMD.effect, 0, 0, 0), st.effect);
      if (p.cmd === CMD.putEffect && (effect || effects)) return take((x) => { const e = new Uint8Array(x.length + 8); e.set(st.effect?.subarray(0, 8) ?? []); e.set(x, 8); st.effect = e; });
      if ([CMD.getInstrument, CMD.getLayer, CMD.getWave, CMD.putInstrument, CMD.putLayer, CMD.putWave].includes(p.cmd)) {
        if (!I) return [ok(ch, 5)];
        const isLayer = [CMD.getLayer, CMD.putLayer].includes(p.cmd), isWave = [CMD.getWave, CMD.putWave].includes(p.cmd);
        if ((isLayer || isWave) && !I.layers.has(l)) return [ok(ch, 6)]; if (isWave && !I.waves.has(w)) return [ok(ch, 8)];
        if (isHeader(p)) return take((x) => { if (isWave) I.waves.set(w, x.slice(0, P.WAVE_SIZE)); else if (isLayer) I.layers.set(l, x.slice(0, P.LAYER_SIZE)); else I.d = x.slice(0, P.INSTRUMENT_SIZE); });
        return give(command(ch, { [CMD.getInstrument]: CMD.putInstrument, [CMD.getLayer]: CMD.putLayer, [CMD.getWave]: CMD.putWave }[p.cmd], i, l ?? 0, w ?? 0), isWave ? I.waves.get(w) : isLayer ? I.layers.get(l) : I.d);
      }
      if (p.cmd === CMD.getTable || p.cmd === CMD.putTable) { // the table the layer plays; a layer without one: taken, but no data goes either way
        if (!I) return [ok(ch, 5)]; if (!I.layers.has(l)) return [ok(ch, 6)];
        const t = openTable ? st.open : I.layers.get(l)[0x22] - 2, x = I.tables.get(t);
        if (p.cmd === CMD.putTable) return take((y) => { if (t < 0) return false; if (!x) { I.d.set(y.subarray(0, 200), 0); return true; } x.set(y.subarray(0, P.TABLE_SIZE)); return true; }); // a missing table: over the instrument itself
        if (t < 0) return [ok(ch)]; const full = new Uint8Array(214); full.set(x ?? I.d.subarray(0, 214)); return give(command(ch, CMD.putTable, i, l, 0), full); // 14 bytes of what follows it come along
      }
      const cmd = [n >> 8, n & 255], chosen = [CMD.getParam, CMD.param].includes(p.cmd) && [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].includes(cmd[0]) && I ? (st.chosen = i) : st.chosen, at = `${cmd[0] ? 0 : chosen}/${cmd}`, same = (q) => q.cmd[0] === cmd[0] && q.cmd[1] === cmd[1], own = [...S, ...TR].find(same);
      if (p.cmd === CMD.getParam) {
        if (cmd[0] === 10) return I ? [ok(ch), param(ch, i, l, w, 10, cmd[1], I.d[LISTED[2].find(same).offset])] : [ok(ch, 5)];
        if (!own && cmd[0] < 9) { const d = I?.own.get(w) === l ? I.waves.get(w) : null, q = LISTED[0].find(same); return d && q ? [ok(ch), param(ch, i, l, w, cmd[0], cmd[1], d[q.offset])] : [ok(ch, 4)]; } const v = st.params.get(at) ?? 0; return [ok(ch), own?.listed ? command(ch, CMD.param, i, l, w, n, v << 3, 0) : param(ch, i, l, w, cmd[0], cmd[1], v)]; }
      if (p.cmd === CMD.param) {
        const v = p.words[4] * 4096 + p.words[5];
        if (own) { st.params.set(at, v & 0xffff & (own.signed ? 0xff : 0xffff)); return []; }
        if (!I) return [ok(ch, 5)];
        const k = cmd[0] === 10 ? 2 : cmd[0] === 9 ? 1 : 0, d = [I.waves.get(w), I.layers.get(l), I.d][k], q = LISTED[k].find(same);
        if (k === 0 && !I.layers.has(l)) return [ok(ch, 6)]; if (!d) return [ok(ch, k ? 6 : 8)];
        const mode = MODES ? I.d[0x2e] : st.patch + 1; if (k < 2 && !((I.d[0x22 + 2 * (mode >= 1 && mode <= 4 ? mode - 1 : 0)] >> l) & 1)) return []; // a layer the patch leaves out: dropped
        if (k === 0 && I.own.get(w) !== l) return []; // another layer's: dropped without a word
        if (k === 2 && cmd[1] === 0) { d[0x22 + 2 * (MODES ? Math.max(0, Math.min(3, d[0x2e] - 1)) : st.patch)] = v; return []; }
        if (!q) return [ok(ch, 3)];
        if (q.raw) d[q.offset] = v; else if (q.set) q.set(d, v & 0x8000 ? (v & 0xffff) - 0x10000 : v); else d[q.offset] = v;
        return [];
      }
      return [ok(ch, 0x17)];
    },
  };
}
