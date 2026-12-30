// The MoonWind and MoonWind Mk II editors against the units' own programs, OS 1.11 and 1.12, in an emulator
// (tools/jomox/moonwind.mjs). Three test files share it, so that each takes about a minute: jomox-moonwind-emu (the first
// MoonWind), jomox-moonwind-mk2-emu (its messages), jomox-moonwind-mk2-display-emu (its displays). Skipped without the programs under re/jomox/moonwind (tools/jomox/moonwind_ops.py makes them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import mk1 from '../../js/devices/defs/jomox-moonwind.js';
import mk2 from '../../js/devices/defs/jomox-moonwind-mk2.js';
import * as F from '../../js/devices/defs/jomox-moonwind-format.js';
import { readParam, writeParam, paramRange, formatParam } from '../../js/core/model/memmap.js';

const TOOL = new URL('../../tools/jomox/moonwind.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const DEFS = { mk1, mk2 }, eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const obj = (def, key) => def.objects.find((o) => o.key === key), par = (def, k, o = 'preset') => obj(def, o).params.find((p) => p.key === k);
const flat = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m.flatMap(flat) : [m]);
const units = {};
/** The unit on its first page, or with Rcv switched on in its Midi menu. */
async function unit(v, rcv = false) {
  if (!units[v]) { const m = await tool.unit(v); m.press(m.adr.home); m.run(400); units[v] = { m, home: tool.snap(m) }; m.press(10, 6, 6, 6, 6, 6, 6, 6, 7); assert.match(m.show(), /RcvOn/); units[v].rcv = tool.snap(m); }
  return tool.restore(units[v].m, rcv ? units[v].rcv : units[v].home);
}
/** Any preset: every setting on a value of its own. */
function varied(def, seed) {
  const o = obj(def, 'preset'), d = o.init();
  o.params.forEach((p, i) => { const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[(seed * 7 + i) % p.options.length][0] : min + (seed * 131 + i * 37) % (max - min + 1)); });
  return F.sendable(def._test.model, F.writeName(d, `Var ${seed}`));
}
const put = (m, d) => { for (let i = 0; i < F.WORDS; i++) m.word(i, F.word(d, i)); };

/** part: messages, display, or both when left out. */
export function check(v, part) {
  const def = DEFS[v], M = F.MODELS[v], S = obj(def, 'preset'), Q = obj(def, 'sequence'), skip = tool?.haveImage(v) ? false : 'needs tools/jomox and the programs under re/jomox/moonwind';

  if (part !== 'display') test(`${M.name}: its own start preset and sequence are the editor's`, { skip }, async () => {
    const m = await unit(v); eq(m.stored(false, 5), S.init());
    const q = m.stored(true, 3).slice(0, F.SEQ), mine = Q.init();
    for (const k of ['bpm', 'last', 'bars', 'div']) assert.equal(readParam(mine, par(def, k, 'sequence')), readParam(q, par(def, k, 'sequence')), k);
    if (v === 'mk1') eq(q.slice(F.SOUND_AT), mine.slice(F.SOUND_AT));
  });

  if (part !== 'display') test(`${M.name}: every controller the editor sends sets exactly that setting`, { skip }, async () => {
    for (const p of S.params.filter((x) => x.send)) {
      const { min, max } = paramRange(p), values = p.options ? p.options.map(([x]) => x) : [min, 1, Math.min(max, 8), max >> 1, max];
      for (const x of values) {
        const m = await unit(v), d = S.init(); put(m, d); writeParam(d, p, x); const out = flat(p.send(x, { channel: 0 }, d)); if (!out.length) continue;
        for (const b of out) m.send(b); m.run(20);
        const at = /^(q|res)\./.test(p.key) ? d.map((b, i) => (i === p.offset ? b & ~3 : b)) : (v === 'mk1' && /^(p\d|fb)$/.test(p.key)) ? d.map((b, i) => (i === p.offset ? b & ~1 : b)) : d;
        eq(m.preset(), at.slice(0, 56), `${p.key} ${x}`);
      }
    }
  });

  if (part !== 'display') test(`${M.name}: a whole preset by controllers, without a pause`, { skip }, async () => {
    for (const seed of [1, 2]) {
      const m = await unit(v), d = varied(def, seed), want = Uint8Array.from(d); put(m, d);
      for (const p of S.params.filter((x) => x.send)) { const r = paramRange(p); if (!/^(fx|routing|rate|int|wave|shape)/.test(p.key)) writeParam(want, p, (r.max & ~3) - 8); }
      const out = def._test.live(want, { channel: 0 }); m.send(out.flat()); m.run(out.length * 1.2 + 60); eq(m.preset(), want.slice(0, 56));
    }
  });

  if (part !== 'display') test(`${M.name}: presets are stored in their place and nowhere else, and come back`, { skip }, async () => {
    for (const [seed, n] of [[3, 0], [4, 1], [5, M.singles - 1]]) {
      const m = await unit(v, true), d = varied(def, seed), before = m.flash.slice(); m.give(flat(S.slots.store(n >> 7, n & 127, { loaded: new Set() }, d))[0], 400);
      eq(m.stored(false, n), d, `preset ${n}`); eq(m.preset(), d.slice(0, 56));
      const at = 2 * (0x10000 + n * 0x40); let other = 0; for (let i = 0; i < before.length; i++) if (before[i] !== m.flash[i] && (i < at || i >= at + 128)) other++; assert.equal(other, 0);
    }
  });

  if (part !== 'display') test(`${M.name}: presets one after another with the editor's pause`, { skip }, async () => {
    const m = await unit(v, true); for (const i of [0, 1, 2, 3]) { m.send(F.message(M, 20 + i, varied(def, 10 + i))); m.run(27 + def.gapAfter(F.message(M, 0, S.init()))); }
    for (const i of [0, 1, 2, 3]) eq(m.stored(false, 20 + i), varied(def, 10 + i));
  });

  if (part !== 'display') test(`${M.name}: a sequence is stored and shown`, { skip }, async () => {
    const m = await unit(v, true), d = Q.init(), set = (k, x) => writeParam(d, par(def, k, 'sequence'), x);
    for (let s = 1; s <= 64; s++) for (let t = 0; t < 6; t++) set(`t${t}s${s}`, (s * 5 + t * 70) % 512);
    set('last', 3); set('bars', 2); set('bpm', 1805); set('div', 4); if (v === 'mk2') set('preset', 7);
    m.give(flat(Q.slots.store(0, 2, { loaded: new Set() }, d))[0], 900); eq(m.stored(true, 2).slice(0, F.SEQ), d);
    m.press(m.adr.home); m.run(300); m.press(9); m.run(300); m.clear(); m.press(9); m.run(400); const shown = m.show(); assert.match(shown, v === 'mk1' ? /C180 02\n.*04 02/ : /180\.5[^]*LaS04 Br02/);
  });

  if (part !== 'display') test(`${M.name}: other messages change nothing`, { skip }, async () => {
    const good = F.message(M, 3, varied(def, 6)), wrong = { product: [3, M.product ^ 0x0f], command: [2, 0x3e], maker: [1, 0x32], type: [4, 2] };
    for (const [what, [at, b]] of Object.entries(wrong)) { const m = await unit(v, true), raw = good.slice(), before = m.flash.slice(), was = m.preset(); raw[at] = b; m.give(raw, 300); assert.ok(Buffer.from(before).equals(Buffer.from(m.flash)), what); eq(m.preset(), was, what); }
    const m = await unit(v), before = m.flash.slice(); m.give(good, 300); assert.ok(Buffer.from(before).equals(Buffer.from(m.flash)), 'with Rcv Off');
  });

  if (part !== 'display') test(`${M.name}: the current preset from its menu arrives as it is`, { skip }, async () => {
    const m = await unit(v), d = varied(def, 8); put(m, d); m.midiOut.length = 0; m.press(10, 6, 6, 6, 6, v === 'mk1' ? 17 : 7); m.run(200);
    const all = m.midiOut.map((x) => x.b ?? x), a = all.indexOf(0xf0), raw = Uint8Array.from(all.slice(a, all.indexOf(0xf7, a) + 1)), x = F.parse(M, raw);
    assert.ok(x, 'one message'); eq(x.data.slice(0, 56), d.slice(0, 56)); assert.ok(def.recognise(raw));
  });

  if (part !== 'display') test(`${M.name}: bank and program change choose the preset`, { skip }, async () => {
    for (const n of [5, 130, M.singles - 1]) { const m = await unit(v, true); m.give(F.message(M, n, varied(def, 9)), 400); m.give(F.message(M, 0, S.init()), 400); for (const b of S.slots.recall(n >> 7, n & 127, { channel: 0 })) m.send(b); m.run(300); eq(m.preset(), varied(def, 9).slice(0, 56), String(n)); }
  });

  const PAGES = v === 'mk1' ? { 'rate.l': [16], 'int.l': [16], 'wave.l': [16], 'env.l': [16], 'rate.r': [16, 6, 6, 6, 6], 'wave.r': [16, 6, 6, 6, 6], 'env.r': [16, 6, 6, 6, 6], routing: [16, 6, 6, 6, 6, 6], input: [16, 6, 6, 6, 6, 6], 'shape.l': [16, 6, 6, 6, 6, 6], 'shape.r': [16, 6, 6, 6, 6, 6], noise: [16, 6, 6, 6, 6, 6], fx: [6], p1: [6], p2: [6], p3: [6], fb: [6] }
      : { 'rate.l': [20], 'int.l': [20], 'wave.l': [20], slide: [20], 'rate.r': [19], 'int.r': [19], 'wave.r': [19], 'env.l': [22], 'env.r': [22], gain: [22], vcam: [22], routing: [16], input: [16], 'shape.l': [16], 'shape.r': [16], noise: [16], nvol: [16], fx: [17], p1: [17], p2: [17], p3: [17], fb: [17],
        ...Object.fromEntries(['a', 'd', 's', 'r'].flatMap((k) => [[`fil.${k}`, [18]], [`vca.${k}`, [18, 18]]])), ...Object.fromEntries([1, 2, 3, 4, 5, 6].flatMap((n) => [[`cv${n}.to`, [29]], [`cv${n}.amt`, [29]]])) };
  const NAME = { rate: 'Rate', int: 'Inty', wave: 'Wave', slide: 'Slide', gain: 'Gain', vcam: 'VCAm', noise: 'Noise', nvol: 'Vol', fb: v === 'mk1' ? 'Fedb' : 'Fed' };
  /** Each setting's page (the keys that open it) and what the display writes for its lowest, a middle and its highest value. */
  const shows = (what, want) => part !== 'messages' && test(`${M.name}: the display shows the editor's texts, ${what}`, { skip }, async () => {
    const starts = new Map();
    for (const [k, keys] of Object.entries(PAGES).filter(([x]) => want(x))) {
      const p = par(def, k), at = keys.join();
      if (!starts.has(at)) { const m = await unit(v); m.press(...keys.slice(0, -1)); starts.set(at, tool.snap(m)); }
      const m = units[v].m, { min, max } = paramRange(p), cut = /^(fil|vca)\.|nvol/.test(k) ? 31 : k === 'noise' ? 511 : max;
      for (const x of p.options ? p.options.map(([y]) => y) : [...new Set([min, Math.min(cut, 5), cut])]) {
        tool.restore(m, starts.get(at)); const d = S.init(); writeParam(d, p, x); put(m, d); m.clear(); m.press(keys.at(-1)); m.run(150);
        const shown = m.show(), text = p.options ? p.options.find(([y]) => y === x)[1] : formatParam(p, x), base = k.split('.')[0];
        if (k.startsWith('cv')) { const l = new RegExp(`CV${k[2]} (.{7}) (\\d{3})`).exec(shown); assert.equal(k.endsWith('to') ? l[1].trim() : String(Number(l[2])), text, k); continue; }
        if (/^(routing|input|shape|fx)/.test(k)) { const line = shown.split('\n').join(' '); assert.ok(line.includes(text === 'Feedback' ? 'Feeback' : text), `${k} ${text}: ${line}`); continue; }
        const label = { p1: 1, p2: 2, p3: 3 }[k] ? ['Revb', 'Rate', 'CMix'][k[1] - 1] : base === 'env' ? (v === 'mk1' ? 'Env' : k === 'env.l' ? 'EAL' : 'EAR') : /^(fil|vca)$/.test(base) ? { a: 'Atac', d: 'Decy', s: 'Sust', r: 'Rels' }[k.at(-1)] : NAME[base];
        const got = shown.split(label)[1]?.trimStart().split(/\s|[A-Z][a-z]{2}|CMix/)[0] || shown.split(label)[1].trimStart().slice(0, 4), number = (t) => (/^[+-]?\d+$/.test(t) ? Number(t) : t);
        assert.equal(number(shown.slice(shown.indexOf(label) + label.length).trimStart().slice(0, /^(rate|wave)/.test(k) && !/^\d/.test(got) ? 3 : 4).trim().replace(/[^\d+-]+$/, (t) => (/^\d/.test(got) ? '' : t))), number(text), `${k} ${x}: ${shown}`);
      }
    }
  });
  const FX = /^(fx|p\d|fb)$/, LFO = /^(rate|int|wave|slide|env)/, CV = /^cv/;
  shows('effect', (k) => FX.test(k)); shows('LFOs', (k) => LFO.test(k)); shows('filter and envelopes', (k) => !FX.test(k) && !LFO.test(k) && !CV.test(k)); if (v === 'mk2') for (const n of [1, 2, 3, 4, 5, 6]) shows(`CV${n}`, (k) => k.startsWith(`cv${n}`));
}

export const checkLosses = () => test('MoonWind Mk II: what its messages lose, as the editor says', { skip: tool?.haveImage('mk2') ? false : 'needs the program under re/jomox/moonwind' }, async () => {
  const m = await unit('mk2', true), M = F.MODELS.mk2, d = obj(mk2, 'preset').init(); F.setWord(d, 8, 64 | 100 << 8);
  m.give(F.message(M, 9, d), 400); assert.equal(F.word(m.stored(false, 9), 8), 64 | 0xe4 << 8, 'attack 100 becomes 228'); assert.ok(mk2.neverSend(F.message(M, 9, d)));
  // its controllers clear what shares their word
  for (const [cc, w, high] of [[100, 12, 0x500], [110, 20, 0x50], [115, 22, 0x900], [117, 21, 0x700]]) { const u = await unit('mk2'); u.word(w, high); u.send([0xb0, cc, 1]); u.run(20); assert.equal(u.word(w), 1, `controller ${cc}`); }
});
