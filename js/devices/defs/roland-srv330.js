// Roland SRV-330 Dimensional Space Reverb (OS 1.07): the definition. How it works: roland-330-common.js and
// docs/devices/roland-srv330.md. The settings of the "Fine" tab and the two pages of reflection tables are in the unit's
// program and in its dump, but not in the manual nor on its Edit pages.
import * as data from './roland-srv330-data.js';
import { make330 } from './roland-330-common.js';

const A = (name) => data.ALGORITHMS.findIndex((a) => a[2] === name);
const steep = new Set([19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 31, 52, 53]); // plates: a pre-delay of 300 ms at most
// the largest Size A and B by algorithm; the others take 32
const sizes = (o) => new Map(Object.entries(o).flatMap(([max, l]) => l.map((a) => [a, Number(max)])));
const SIZE_A = sizes({ 30: [1, 7, 8, 9, 11, 15, 20, 23, 24, 30, 32, 34, 42, 45, 49, 53, 56, 57], 34: [3, 13, 17, 27, 28, 36, 44, 51], 38: [37, 38, 39] }), SIZE_B = sizes({ 30: [1, 4, 11, 15, 20, 22, 24, 26, 28, 30, 32, 34, 42, 45], 34: [3, 6, 9, 13, 17, 36, 44], 38: [37, 38, 39] });
const nlr = (x, t) => [['nlr', `3D NLR ${x}`, t], ['nlr', `Envelope ${x}`, t]];
const envelope = (t, l) => ({ envelope: { times: t.map((i) => `p${i}`), levels: [...l.map((i) => `p${i}`), 0], label: 'Envelope' } });
const eq = ['Low frequency', 'Low gain', 'Low Q', 'Mid frequency', 'Mid gain', 'Mid Q', 'High frequency', 'High gain', 'High Q'];
const NOT = 'Not in the manual, and not on the Edit pages of the unit.';

// ------------------------------------------------------------------ the reflection tables of 3D ER and 3D Ambience
function tables(kit) {
  const { range, two, low, hz, turn, sign } = kit, LETTERS = 'ABCDEFGHIJKL';
  const KINDS = [{ key: 'er', page: '3D reflections', icon: '⋮', label: '3D reflections table', count: 16, taps: 6, at: 0x38000, user: '3D reflections table' }, { key: 'amb', page: '3D ambience', icon: '⌂', label: '3D ambience table', count: 8, taps: 12, at: 0x39000, user: '3D ambience table' }];
  const w = (d, at) => (d[at] | d[at + 1] << 8) << 16 >> 16, pw = (d, at, v) => { d[at] = v & 255; d[at + 1] = v >> 8 & 255; return d; };
  const objects = KINDS.map((k) => {
    const size = k.taps * 13 + 20, tail = k.taps * 13, params = [], layout = [], bytes = size * 2;
    const word = (key, label, group, at, min, max, x) => params.push({ key, label, group, offset: at, size: 2, min, max, get: (d) => w(d, at), set: (d, v) => pw(d, at, v), ...x });
    range(k.taps).forEach((i) => {
      const o = i * 13, g = `Reflection ${LETTERS[i]}`, c = LETTERS[i].toLowerCase(); layout.push({ group: g });
      word(`${c}elv`, 'Elevation', g, o + 1, -60, 60, { format: (v) => `${sign(v, v)}°` }); word(`${c}azm`, 'Azimuth', g, o + 3, -180, 180, { format: turn(1) });
      for (const n of [1, 2]) {
        const at = o + (n === 1 ? 5 : 9); word(`${c}dy${n}`, `Delay ${n}`, g, at, 0, 743, { format: (v) => `${v} ms` });
        params.push({ key: `${c}lv${n}`, label: `Level ${n}`, group: g, offset: at + 2, size: 1, min: -100, max: 100, get: (d) => d[at + 2] << 24 >> 24, set: (d, v) => { d[at + 2] = v & 255; return d; } }, { key: `${c}eq${n}`, label: `Damping ${n}`, group: g, offset: at + 3, size: 1, options: [[1, 'HF 1'], [2, 'HF 2'], [3, 'HF 3']], help: 'Which of the three filters below.' });
      }
      params.push({ key: `${c}sol`, label: 'Solo', group: g, offset: o, size: 1, options: two(['Off', 'On']), control: 'switch' });
    });
    for (const n of [1, 2, 3]) { word(`hf${n}`, `HF ${n} frequency`, 'High damping', tail + 4 * n - 4, 400, 20000, { format: hz }); word(`hl${n}`, `HF ${n} gain`, 'High damping', tail + 4 * n - 2, -360, 0, { format: (v) => `${(v / 10).toFixed(1)} dB` }); }
    for (const n of [1, 2, 3, 4]) word(`ap${n}`, `All-pass ${n}`, 'Diffusion', tail + 10 + 2 * n, 1, 3000, { help: `ALPS${n} in the unit's program.` });
    layout.push({ group: 'High damping' }, { group: 'Diffusion' });
    /** A table of our own: reflections around the listener, later ones softer. */
    const make = (n = 0) => { const d = new Uint8Array(size); range(k.taps).forEach((i) => { const o = i * 13, t = 14 + n * 6 + i * (120 / k.taps + n); pw(d, o + 1, (i % 3 - 1) * 24); pw(d, o + 3, (i % 2 ? 1 : -1) * (30 + (i * 57) % 145)); pw(d, o + 5, Math.round(t)); d[o + 7] = Math.round(70 * 0.86 ** i); d[o + 8] = 1 + (i % 3); pw(d, o + 9, Math.round(t * 1.9)); d[o + 11] = Math.round(40 * 0.86 ** i); d[o + 12] = 3; }); [8000, -30, 4000, -60, 2000, -120, 1000, 1442, 2080, 3000].forEach((v, i) => pw(d, tail + 2 * i, v)); return d; };
    const legal = (x) => { const d = Uint8Array.from(x); for (const p of params) { const v = p.get ? p.get(d) : d[p.offset], lo = p.min ?? p.options[0][0], hi = p.max ?? p.options.at(-1)[0], to = Math.max(lo, Math.min(hi, v)); if (to !== v) { if (p.set) p.set(d, to); else d[p.offset] = to; } } return d; };
    const at = (i) => k.at + bytes * i, from = (c, i) => { const b = c.bytes(at(i), size); return b; };
    const store = (i, d, ctx) => [...kit.split(at(i), low([...legal(d)]), ctx), kit.done(ctx)];
    const read = async (api, i) => from(await kit.read(api, k.at, 0x2000, (c) => from(c, i), 'the tables'), i), st = (ctx) => kit.stateOf(ctx).edit;
    const lvl = k.key === 'er' ? '3D ER table' : '3D ambience table';
    return { ...k, base: k.at, size, store, from, at, make, legal, obj: {
      key: k.key, page: k.page, icon: k.icon, label: k.label, size, cols: 4, mainlib: false, notLive: true, fetchOnOpen: false, readNeedsButton: 'open a table in the list', init: () => make(), params, layout,
      groupInfo: Object.fromEntries(range(k.taps).map((i) => [`Reflection ${LETTERS[i]}`, { envelope: false }])),
      note: `The programs share these ${k.count} tables: "${lvl}" on the Fine tab of a program selects one. ${NOT}`,
      fetch: (api) => read(api, st(api.ctx)[k.key]),
      sendAll: { label: 'Send', title: 'Write the table into the unit, where it was opened', memory: true, question: (_d, ctx) => `Replace ${k.user} ${st(ctx)[k.key] + 1} on the SRV-330? Every program that uses it changes.`, build: (d, ctx) => store(st(ctx)[k.key], d, ctx) },
      actions: [{ label: 'Init', title: 'A table of this editor', sends: false, run: async (api) => { api.setData(make()); return false; } }],
      toSyx: (d, ctx) => store(st(ctx)[k.key], d, ctx).flat(), fromSyx: (msgs) => { const c = kit.collect(msgs); for (let i = 0; i < k.count; i++) { const d = from(c, i); if (d) return d; } return null; },
      slots: { label: 'Tables', banks: [[0, `Tables 1-${k.count}`]], count: () => k.count, slotLabel: (_b, i) => String(i + 1), name: () => '', writable: () => true, scannable: () => false, note: () => 'Edit reads a table. Store needs Memory Protect off.',
        fetch: async (api, _b, i) => { const d = await read(api, i); st(api.ctx)[k.key] = i; return d; }, store: (_b, i, ctx, d) => store(i, d, ctx), storeQuestion: (_b, i) => `Replace ${k.user} ${i + 1} on the SRV-330? Every program that uses it changes.`,
        stored: async (api, _b, i, d) => { await kit.pause(api.g.demo ? 5 : 900); const x = await read(api, i), y = legal(d); if (x.every((v, j) => v === y[j])) return true; api.toast?.('Not stored: switch Memory Protect of the SRV-330 off.', 'warn', 8000); return false; } },
    } };
  });
  const whole = (c) => objects.every((k) => range(k.count).every((i) => k.from(c, i))), any = (c) => objects.flatMap((k) => range(k.count).filter((i) => k.from(c, i)).map((i) => [k, i]));
  return {
    objects: objects.map((k) => k.obj), tables: objects,
    demo: (take) => { for (const k of objects) for (let i = 0; i < k.count; i++) take(k.store(i, k.make(i), { deviceId: 0 }).slice(0, -1)); },
    answer: (out) => objects.flatMap((k) => out(k.base, k.base + 2 * k.size * k.count)),
    what: (a) => { const k = objects.find((x) => a >= x.base && a < x.base + 2 * x.size * x.count); return k ? `${k.user} ${Math.floor((a - k.base) / (2 * k.size)) + 1}` : null; },
    words: (c) => { const n = any(c).length; return n ? [`${n} reflection table${n > 1 ? 's' : ''}`] : []; },
    items: (c) => any(c).map(([k, i]) => ({ key: `${k.key}${i}`, label: `${k.user} ${i + 1}`, name: `Table ${i + 1}`, object: k.key, data: k.from(c, i), msgs: k.store(i, k.from(c, i), { deviceId: 0 }) })),
    dump: (wait) => [{ label: 'Reflection tables', entry: 'Reflection tables', bytes: (ctx) => kit.rq1(0x38000, 0x2000, ctx), accept: (raw) => { const m = kit.parse(raw); return !!m && !m.ask && m.addr >= 0x38000 && m.addr < 0x3ffff; }, expect: (got) => whole(kit.collect(got)), seconds: 3, ...wait }],
    requests: [{ label: 'Reflection tables', bytes: (ctx) => kit.rq1(0x38000, 0x2000, ctx) }],
  };
}

// ------------------------------------------------------------------ translation
const common = {
  algorithm(fx) {
    const on = (k) => fx[k] && (fx[k].level ?? 1) > 0, rv = on('reverb') && String(fx.reverb.type || ''), plate = /plate/i.test(rv || '');
    if (rv === false) return on('delay') || on('chorus') ? A('DLY_CHO') : null;
    if (/non ?lin|gate|inverse|reverse/i.test(rv)) return A('NLR');
    if (on('delay')) return plate ? A('ER_STK_PLT_STK_DL') : A('ER_STK_DLY'); if (on('chorus')) return A('ER_STK_CHO'); return plate ? A('PLT_STK') : A('ER_STK');
  },
  read(d, { val, has }) {
    const fx = {}, u = (v, m) => Math.min(1, Math.abs(v) / m), text = data.ALGORITHMS[d[17]] || [];
    if (has(d, 4)) { const s = val(d, 4) / 100; fx.reverb = { type: /^PLT/.test(text[2]) ? 'Plate' : text[1], seconds: s, time: u(s, 25), preDelayMs: val(d, 5), preDelay: u(val(d, 5), 160), damping: u(val(d, 10), 360), level: 1 }; }
    else if (has(d, 16)) fx.reverb = { type: 'Non-linear reverb', gateMs: [22, 23, 24, 25].reduce((a, i) => a + val(d, i), 0), preDelayMs: val(d, 21), level: 1 };
    if (has(d, 51)) fx.delay = { type: 'Delay', ms: val(d, 51), time: u(val(d, 51), 1000), feedback: u(val(d, 52), 100), level: u(val(d, 53), 100) };
    if (has(d, 58)) fx.chorus = { type: /PHA/.test(text[2]) ? 'Phaser' : 'Chorus', hz: val(d, 58) / 100, rate: u(val(d, 58), 1000), depth: u(val(d, 59), 100), level: 1 };
    return fx;
  },
  write(d, fx, r, used, { put, has, clamp }) {
    const rv = fx.reverb, dl = fx.delay, ch = fx.chorus;
    if (rv && (has(d, 4) || has(d, 16))) {
      used.add('reverb'); const pd = Number.isFinite(rv.preDelayMs) ? rv.preDelayMs : Number.isFinite(rv.preDelay) ? rv.preDelay * 160 : null, s = Number.isFinite(rv.seconds) ? Math.abs(rv.seconds) : Number.isFinite(rv.time) ? rv.time * 25 : null;
      if (has(d, 4)) { if (s) put(d, 4, clamp(s * 100, 1, 10000)); if (pd !== null) put(d, 5, clamp(pd, 0, 300)); if (Number.isFinite(rv.damping)) put(d, 10, -clamp(rv.damping * 360, 0, 360)); if (Number.isFinite(rv.level)) put(d, 67, clamp(rv.level * 100, 0, 200)); } else {
        for (const [t, l] of [[22, 26], [35, 39]]) { if (Number.isFinite(rv.gateMs)) [0.1, 0.6, 0.2, 0.1].forEach((x, i) => put(d, t + i, clamp(rv.gateMs * x, 1, 1200))); [100, 90, 60].forEach((v, i) => put(d, l + i, v)); } if (pd !== null) { put(d, 21, clamp(pd, 0, 800)); put(d, 34, clamp(pd, 0, 800)); }
      }
      r.approximated.push(`Reverb (${rv.type || 'reverb'}): the nearest algorithm, with its time, pre-delay and damping`);
    }
    if (dl && has(d, 51)) {
      used.add('delay'); const ms = Number.isFinite(dl.ms) ? dl.ms : Number.isFinite(dl.time) ? dl.time * 1000 : 300;
      for (const i of [51, 54]) { put(d, i, clamp(ms, 0, 370)); if (Number.isFinite(dl.feedback)) put(d, i + 1, clamp(dl.feedback * 100, -100, 100)); if (Number.isFinite(dl.level)) put(d, i + 2, clamp(dl.level * 100, 0, 100)); }
      r.approximated.push(ms > 370 ? 'Delay: 370 ms is the longest time' : 'Delay: time, feedback and level');
    }
    if (ch && has(d, 58)) { used.add('chorus'); const hz = Number.isFinite(ch.hz) ? ch.hz : (ch.rate ?? 0.05) * 10; put(d, 58, clamp(hz * 100, 1, 1000)); if (Number.isFinite(ch.depth)) put(d, 59, clamp(ch.depth * 100, 0, 100)); r.approximated.push('Chorus: rate and depth'); }
  },
};

const made = make330({
  id: 'roland-srv330', model: 'SRV-330', code: 0x59, data, programs: 100, slots: 135, gap: 25, busy: 1500, tail: 0x39aff,
  algorithmText: ([n, name, dsp]) => `${n} ${name.replace('Rev+Plt+Dly', 'Reverb + Plate + Delay').replace('Di-Mix Cho Rev', 'Di-Mix Chorus Reverb').replace('2 x Chorus Rev', '2 x Chorus Reverb')} (${dsp})`,
  control: { first: 68, each: 4, count: 5, trg: 70, prm: 91, bypass: 92, level: 67, eq: 42 },
  limit: (id, alg) => (id === 5 ? (steep.has(alg) ? 300 : 800) : id === 124 ? SIZE_A.get(alg) : id === 125 ? SIZE_B.get(alg) : undefined),
  // The first Target that changes after a program loads also sets the early reflections' Diffusion to 2 (seen in the unit's OS): send Diffusion again.
  also: (id, d, { has }, target) => (target && has(d, 2) ? [2] : []),
  help: { 124: 'SizeA on the display. A value above 32 goes out with Send only.', 125: 'SizeB on the display. A value above 32 goes out with Send only.' },
  sections: [{ key: 'main', label: 'Reverb' }, { key: 'nlr', label: '3D NLR' }, { key: 'eq', label: 'EQ' }, { key: 'control', label: 'Control' }, { key: 'fine', label: 'Fine' }],
  cards: [
    ['main', 'Reverb', '4-6'], ['main', 'Early reflections', '0-3', { labels: ['Level', 'Time', 'Diffusion', 'High damping (3D)'] }], ['main', 'Damping', '7-10', { labels: ['Low frequency', 'Low gain', 'High frequency', 'High gain'], info: { envelope: false } }], ['main', 'Plate', '11-12', { labels: ['Depth', 'Brilliance'] }],
    ['main', '3D and ambience', '13-15', { labels: ['3D effect', 'Room size', 'High damping'] }], ['main', 'Delay A', '51-53', { labels: ['Time', 'Feedback', 'Level'] }], ['main', 'Delay B', '54-56', { labels: ['Time', 'Feedback', 'Level'] }], ['main', 'Chorus', '57-60', { labels: ['Pre-delay', 'Rate', 'Depth', 'Phase'] }],
    ['main', 'Gate', '61-66', { labels: ['Mode', 'Balance', 'Threshold', 'Attack', 'Hold', 'Release'], info: { envelope: false } }], ['main', 'Output', '67,93', { labels: ['Effect level', 'Input'] }],
    ['nlr', '3D NLR A', '16-21', { labels: ['Type', 'Elevation 1', 'Azimuth 1', 'Elevation 2', 'Azimuth 2', 'Pre-delay'] }], ['nlr', 'Envelope A', '22-28', { labels: ['Time 1', 'Time 2', 'Time 3', 'Time 4', 'Level 1', 'Level 2', 'Level 3'], info: envelope([22, 23, 24, 25], [26, 27, 28]) }],
    ['nlr', '3D NLR B', '29-34', { labels: ['Type', 'Elevation 1', 'Azimuth 1', 'Elevation 2', 'Azimuth 2', 'Pre-delay'] }], ['nlr', 'Envelope B', '35-41', { labels: ['Time 1', 'Time 2', 'Time 3', 'Time 4', 'Level 1', 'Level 2', 'Level 3'], info: envelope([35, 36, 37, 38], [39, 40, 41]) }],
    ['eq', 'EQ', '42-50', { labels: eq, wide: true }], ['eq', 'EQ before block A', '152-160', { labels: eq, wide: true }], ['eq', 'EQ before block B', '161-169', { labels: eq, wide: true }],
    ['fine', 'Input', '94', { labels: ['Range'], info: { note: NOT + ' The same is true for every card of this tab.' } }], ['fine', '3D tables', '150-151', { labels: ['3D ER table', '3D ambience table'], info: { note: 'The tables themselves are on two pages of their own.' } }],
    ['fine', 'Early reflections A', '95,98-100', { labels: ['Diffusion step', 'Table', 'Time scale', 'Pre-delay'] }], ['fine', 'Reflections envelope A', '101-107', { labels: ['Time 1', 'Time 2', 'Time 3', 'Time 4', 'Level 1', 'Level 2', 'Level 3'], info: envelope([101, 102, 103, 104], [105, 106, 107]) }],
    ['fine', 'Early reflections B', '96-97,108-110,118', { labels: ['Diffusion step', 'Diffusion B/A', 'Table', 'Time scale', 'Pre-delay', 'Level B/A'] }], ['fine', 'Reflections envelope B', '111-117', { labels: ['Time 1', 'Time 2', 'Time 3', 'Time 4', 'Level 1', 'Level 2', 'Level 3'], info: envelope([111, 112, 113, 114], [115, 116, 117]) }],
    ['fine', 'Reverb A', '124,119-120,128,130,132,134,136,138,140', { labels: ['Size', 'Second delay', 'Second delay level', 'Release density', 'Low time, of mid', 'Time high cut', 'High cut', 'Crossover', 'Definition', 'Attack'] }],
    ['fine', 'Reverb B', '125,121-123,126-127,129,131,133,135,137,139,141', { labels: ['Size', 'Pre-delay', 'Second delay', 'Second delay level', 'Time B/A', 'Density B/A', 'Release density B/A', 'Low time B/A', 'Time high cut', 'High cut', 'Crossover', 'Definition', 'Attack'] }],
    ['fine', 'Damping B', '142-145', { labels: ['Low frequency B/A', 'Low gain B-A', 'High frequency B/A', 'High gain B-A'], info: { envelope: false } }], ['fine', 'Plates', '146-149', { labels: ['Type A', 'Type B', 'Depth B/A', 'Brilliance B/A'] }], ['fine', 'Chorus B', '170-171', { labels: ['Rate B/A', 'Depth B/A'] }],
    ['fine', 'Mixer A', '172-175', { labels: ['Reflections L', 'Reflections R', 'Reverb L', 'Reverb R'] }], ['fine', 'Mixer B', '176-179', { labels: ['Reflections L', 'Reflections R', 'Reverb L', 'Reverb R'] }],
  ],
  eqs: [['EQ', 42], ['EQ before block A', 152], ['EQ before block B', 161]],
  starts: [['Hall', A('ER_STK'), { 4: 240, 5: 28, 6: 70, 9: 6500, 10: -90, 1: 70 }], ['Room', A('ER_TAP'), { 4: 80, 5: 6, 6: 60, 1: 30, 9: 7000, 10: -60 }], ['Plate', A('PLT_STK'), { 4: 180, 5: 12, 6: 80, 11: 60, 12: 60 }], ['Hall + Delay', A('ER_STK_DLY'), { 4: 200, 5: 30, 51: 330, 52: 30, 53: 45, 54: 247, 55: 25, 56: 40 }],
    ['Chorus Reverb', A('ER_STK_CHO'), { 4: 220, 58: 45, 59: 45, 57: 80 }], ['3D Reverb', data.ALGORITHMS.findIndex((a) => a[0] === 16), { 4: 180, 13: 80 }], ['3D Ambience', A('AMB'), { 13: 80, 14: 45, 15: -60 }], ['Gated', A('NLR'), { 22: 20, 23: 160, 24: 60, 25: 20, 35: 25, 36: 170, 37: 60, 38: 20 }], ['Delay Chorus', A('DLY_CHO'), { 51: 300, 52: 35, 53: 60, 54: 225, 55: 30, 56: 55, 58: 60, 59: 40 }], ['Phaser Delay', A('PHA_DLY'), { 58: 30, 59: 60, 51: 340, 52: 30, 53: 45 }]],
  common, extra: tables,
  coverage: 'Edits all 180 settings of the 100 user programs, more than the manual names, the reflection tables, the system settings and the program change map. Selects the 300 presets. Checked with its own OS in an emulator, not on hardware.',
});
export default made.def;
export const _test = made._test;
