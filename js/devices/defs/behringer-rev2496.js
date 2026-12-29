// Behringer REV2496 V-Verb Pro: editor (docs/devices/behringer-rev2496.md; settings and names in behringer-rev2496-data.js).
// Built from published documents, mainly Behringer's MIDI implementation (Rev. A): most of the unit's program is encrypted, so nothing here was read or checked there.
//   engine A, engine B and the combinations each have a MIDI channel (here: the channel, + 1, + 2)
//   Bn 00 00, Bn 20 bank (0 ROM, 1 USER), Cn 1-100     recalls a preset (the number goes out as shown, not one lower)
//   Bn 63 / 62 NRPN, Bn 06 / 26 value (7 bits each)    one setting of the preset that plays
//   F0 00 20 32 dev 16 60 00 00 F7                     asks for the temporary edit buffer: both engines and the combination
//   F0 00 20 32 dev 16 20 00 00 len data F7            that buffer, from the unit or to it (dev: the combination channel)
// The document does not say what the bytes of a preset mean, nor the numbers of the USER presets: the editor keeps a buffer as
// it came and does not show it. No message chooses an algorithm: one comes from the ROM preset 001-014 that uses it. STORE is
// a key on the unit. Every other SysEx is blocked (20 / 21 with a number overwrite USER presets, 34 writes the unit's program).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { fxGenerator } from './fx-generator.js';
import { findBytes, firmwarePresets, withFirmware } from './firmware-presets.js';
import { ALGS, GROUPS, ROM_COMBI, ROM_ENGINE, SETTINGS, SETUP } from './behringer-rev2496-data.js';

const WHO = 'Behringer REV2496', PRODUCT = 0x16, WORDS = 31, SIZE = WORDS * 2, COMBI = SETUP.length, FAMILY = 'behringer-rev2496';
const unit01 = (v) => Math.min(1, Math.max(0, v));
const chan = (ctx, part) => ((ctx?.channel ?? 0) + part) & 15;

// ---------------------------------------------------------------- a preset: the algorithm, then its settings (16 bits each)
const word = (d, i) => d[i * 2] | (d[i * 2 + 1] << 8), setWord = (d, i, v) => { d[i * 2] = v & 255; d[i * 2 + 1] = v >> 8; };
const algOf = (d) => ALGS[d[0]] ?? ALGS[0];
const maxOf = (a, n) => a.max?.[n] ?? (n === 7 ? a.er.length - 1 : SETTINGS[n].max);
const formatOf = (a, n) => a.format?.[n] ?? SETTINGS[n].format;
const at = (d, n) => algOf(d).order.indexOf(+n) + 1; // 0: the algorithm does not have this setting
const get = (d, n) => { const i = at(d, n); return i ? word(d, i) : 0; };
const put = (d, n, v) => { const i = at(d, n); if (i) setWord(d, i, Math.min(maxOf(algOf(d), n), Math.max(0, Math.round(v)))); return !!i; };
function start(a = 0) {
  const d = new Uint8Array(SIZE); d[0] = a;
  for (const n of ALGS[a].order) { const top = maxOf(ALGS[a], n); put(d, n, SETTINGS[n].start * (top < SETTINGS[n].max ? top / SETTINGS[n].max : 1)); }
  return d;
}
/** Bytes from a file or an older entry: a known algorithm, every value in its range, nothing behind the last one. */
function fit(data) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => data?.[i] ?? 0); if (d[0] >= ALGS.length) return start(0);
  const a = algOf(d); d[1] = 0; for (let i = 1; i < WORDS; i++) setWord(d, i, i > a.order.length ? 0 : Math.min(word(d, i), maxOf(a, a.order[i - 1]))); return d;
}
const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
const name = (d) => algOf(d).name;

// ---------------------------------------------------------------- messages
const nrpn = (ch, n, v) => [[0xb0 | ch, 99, n >> 7], [0xb0 | ch, 98, n & 127], [0xb0 | ch, 6, v >> 7], [0xb0 | ch, 38, v & 127]];
const recall = (ch, bank, i) => [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, bank], [0xc0 | ch, i + 1]];
const values = (ch, d) => algOf(d).order.flatMap((n) => nrpn(ch, n, get(d, n)));
/** The ROM preset of the algorithm (001-014, in the order of ALGS), then every setting. */
const whole = (ch, data) => { const d = fit(data); return [...recall(ch, 0, d[0]), ...values(ch, d)]; };

/** F0 7D "BD" 16 <algorithm> <values, two 7-bit bytes each> F7: a preset in a file. The unit has no message for one. */
const MARK = [0xf0, 0x7d, 0x42, 0x44, PRODUCT], LAST = MARK.length + 1 + (WORDS - 1) * 2;
const mark = (data) => { const d = fit(data), out = [...MARK, d[0]]; for (let i = 1; i < WORDS; i++) out.push(word(d, i) >> 7, word(d, i) & 127); return [...out, 0xf7]; };
const isMark = (r) => r?.length === LAST + 1 && MARK.every((v, i) => r[i] === v) && r[5] < ALGS.length && r[LAST] === 0xf7;
const fromMark = (r) => { const d = new Uint8Array(SIZE); d[0] = r[5]; for (let i = 1; i < WORDS; i++) setWord(d, i, (r[4 + i * 2] << 7) | r[5 + i * 2]); return fit(d); };
const isUnit = (r) => r?.[0] === 0xf0 && r[1] === 0 && r[2] === 0x20 && r[3] === 0x32 && r[5] === PRODUCT;
const isOwn = (r) => isMark(r) || isUnit(r);
const sys = (dev, ...body) => [0xf0, 0, 0x20, 0x32, dev, PRODUCT, ...body, 0xf7];
/** The temporary edit buffer, number 0: nothing is stored with it. */
const isBuffer = (r) => isUnit(r) && r[4] < 128 && r[6] === 0x20 && r[7] === 0 && r[8] === 0 && r.length > 11 && r[r.length - 1] === 0xf7;
const askBuffer = (dev) => sys(dev, 0x60, 0, 0), askName = (dev) => sys(dev, 1);
/** The answer to the question "identify": the name of the product and the version, as text. */
const nameIn = (r) => (isUnit(r) && r[6] === 2 ? String.fromCharCode(...Array.from(r.slice(7, -1)).filter((v) => v >= 32 && v < 127)).trim() : null);
const OK = (r) => isBuffer(r) || (isUnit(r) && ((r.length === 10 && r[6] === 0x60) || (r.length === 8 && r[6] === 1)));
/** All its SysEx but the edit buffer and the two questions: the update writes its program, a numbered preset replaces a USER preset. */
const neverSend = (r) => !OK(r) && (r?.[0] === 0xf0 && r[1] === 0 && r[2] === 0x20 && r[3] === 0x32) || (r?.[0] === 0xf0 && MARK.every((v, i) => r[i] === v));

// ---------------------------------------------------------------- the ROM presets, from the user's own firmware file
const REC = 160, COUNT = 100;
/** 100 records, 25 in each 4 KB: 32 words of 4 bytes, the name, CD 50 at the end. The ROM bank starts with one preset of each algorithm. */
function findRom(image) {
  const place = (o, i) => o + Math.floor(i / 25) * 0x1000 + (i % 25) * REC, title = ROM_ENGINE[0].padEnd(12);
  for (let hit = findBytes(image, title); hit >= 0; hit = findBytes(image, title, hit + 1)) {
    const o = hit - 128; if (o < 0 || place(o, 99) + REC > image.length) continue;
    const ok = Array.from({ length: COUNT }, (_, i) => place(o, i)).every((p, i) => image[p + 158] === 0xcd && image[p + 159] === 0x50 && image[p] < ALGS.length && (i >= ALGS.length || image[p] === i));
    if (ok) return Uint8Array.from(Array.from({ length: COUNT }, (_, i) => Array.from(image.subarray(place(o, i), place(o, i) + REC))).flat());
  }
  return null;
}
export const firmware = firmwarePresets({ id: 'behringer-rev2496', unit: 'REV2496', what: 'ROM presets', file: "the REV2496's flash image (512 KB)", size: COUNT * REC, find: findRom, shipped: () => null });
const romPreset = (i) => { const w = firmware.whole(); if (!w) return null; const d = new Uint8Array(SIZE); for (let k = 0; k < WORDS; k++) { d[k * 2] = w[i * REC + k * 4]; d[k * 2 + 1] = w[i * REC + k * 4 + 1]; } return fit(d); };

// ---------------------------------------------------------------- the settings on the page
const numbers = Object.keys(SETTINGS).map(Number);
const PLAIN = 'The number that MIDI uses. The display of the unit shows the real value.', TOLD = new Set(['decay', 'ratio', 'bassMult', 'loDecay', 'midDecay', 'hiDecay']); // their help gives the ends of the scale
const REAL = new Set(['knee', 'attack', 'density', 'rise', 'wave']); // numbers that the display shows as they are
const pageParams = (part) => [
  { key: 'alg', group: 'Algorithm', label: 'Algorithm', offset: 0, options: ALGS.map((a, i) => [i, `${i + 1} ${a.name}`]), relayout: true, set: (d, v) => { if (v !== d[0]) d.set(start(v)); }, send: (_v, ctx, d) => whole(chan(ctx, part), d),
    help: 'A new algorithm recalls the ROM preset that uses it (001 to 014), then sends every setting.' },
  ...numbers.map((n) => {
    const s = SETTINGS[n], text = (a) => [`NRPN ${n}.`, s.help, n === 16 ? `0 to 100: ${a.decay}. The ends move with Size.` : '', formatOf(a, n) || s.options || n === 7 || REAL.has(s.key) || TOLD.has(s.key) ? '' : PLAIN].filter(Boolean).join(' ');
    return {
      key: s.key, group: s.group, label: s.label, min: 0, max: s.max, get: (d) => get(d, n), set: (d, v) => put(d, n, v), send: (v, ctx) => nrpn(chan(ctx, part), n, v),
      dynamic: (d) => {
        const a = algOf(d); if (!at(d, n)) return { hidden: true }; const options = n === 7 ? a.er : s.options, help = text(a), label = a.label?.[n] ?? s.label;
        return options ? { label, options, min: undefined, max: undefined, help } : { label, min: 0, max: maxOf(a, n), ...(formatOf(a, n) ? { format: formatOf(a, n) } : {}), help };
      },
    };
  }),
];

// ---------------------------------------------------------------- Head Library
const pick = (d, n) => (at(d, n) ? get(d, n) / maxOf(algOf(d), n) : undefined), centre = (v) => (v === undefined ? undefined : Math.abs(v - 0.5) * 2);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
function toCommon(data) {
  const d = fit(data), a = algOf(d), e = {}, type = a.name;
  if (a.kind === 'R') e.reverb = clean({ type, time: pick(d, 16), size: pick(d, 15), predelay: pick(d, 4), damping: at(d, 17) ? 1 - pick(d, 17) : undefined, diffusion: pick(d, 18), level: pick(d, 1) });
  if (a.kind === 'D') e.delay = clean({ type, time: pick(d, 61), feedback: centre(pick(d, 62)), level: pick(d, 1) });
  if (a.kind === 'M') e.modulation = clean({ type, rate: pick(d, 95), depth: pick(d, 101) ?? pick(d, 96), feedback: pick(d, 89) ?? centre(pick(d, 106)), level: pick(d, 84) });
  if (a.kind === 'C') e.compressor = { type, threshold: pick(d, 117), ratio: pick(d, 118), attack: pick(d, 121), release: pick(d, 123), level: 1 };
  return { model: 1, kind: 'effect', effects: e, extra: { family: FAMILY, inUse: type, data: Array.from(d), match: hashBytes(d) } };
}
const REVERBS = [[/GATE/, 6], [/REVERSE/, 7], [/PLATE|SPRING/, 4], [/AMBI|EARLY|ROOM/, 5], [/THEAT|STAGE|STUDIO|CLUB|ARENA/, 3], [/CATH|CHURCH|CHAPEL/, 2], [/HALL|CONCERT/, 1]];
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && x.data?.length === SIZE) { r.mapped.push(`Preset (exact: ${x.inUse || 'all settings'})`); return { data: fit(x.data), report: tidy(r) }; }
  const fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, up = (e) => String(e?.type ?? '').toUpperCase(), key = fx.modulation ? 'modulation' : 'chorus';
  const got = on(fx.reverb) ? ['reverb', REVERBS.find(([re]) => re.test(up(fx.reverb)))?.[1] ?? 0] : on(fx.delay) ? ['delay', 8] : on(fx[key]) ? [key, /PHAS/.test(up(fx[key])) ? 11 : /TREM|PAN/.test(up(fx[key])) ? 12 : 10] : on(fx.compressor) ? ['compressor', 13] : null;
  if (!got) { r.dropped.push('No effect in the source sound that this unit has: the preset keeps its settings'); return { data: base ? fit(base) : start(0), report: tidy(r) }; }
  const [use, a] = got, d = start(a), s = fx[use], set = (n, v) => { if (Number.isFinite(v) && at(d, n)) put(d, n, unit01(v) * maxOf(ALGS[a], n)); }, fold = (v) => (Number.isFinite(v) ? 0.5 + unit01(v) / 2 : undefined);
  if (use === 'reverb') { set(16, s.time); set(15, s.size); set(4, s.predelay); set(17, s.damping === undefined ? undefined : 1 - s.damping); set(18, s.diffusion); set(1, s.level); }
  if (use === 'delay') { set(61, s.time); set(69, s.time); set(62, fold(s.feedback)); set(70, fold(s.feedback)); set(1, s.level); }
  if (use === key) { set(95, s.rate); set(101, s.depth); set(96, s.depth); set(89, s.feedback); set(106, fold(s.feedback)); set(84, s.level); }
  if (use === 'compressor') { set(117, s.threshold); set(118, s.ratio); set(121, s.attack); set(123, s.release); }
  r.approximated.push(`${use[0].toUpperCase()}${use.slice(1)} → ${ALGS[a].name}`);
  for (const k of Object.keys(fx)) if (fx[k] && k !== use) r.dropped.push(k === 'eq' ? 'EQ bands' : `Effect ${k} (one algorithm in each engine)`);
  return { data: d, report: tidy(r) };
}

// ---------------------------------------------------------------- the pages
const PARTS = [['a', 'Engine A', '◆', 0], ['b', 'Engine B', '◇', 1]];
const slotLabel = (_b, n) => String(n + 1).padStart(3, '0');
const slotsOf = (part, romNames, more) => ({
  label: part === 2 ? 'Combinations' : 'Presets', banks: [[0, 'ROM'], [1, 'USER']], count: COUNT, slotLabel, names: (b) => (b ? Array(COUNT).fill('') : romNames),
  writable: () => false, recall: (b, i, ctx) => recall(chan(ctx, part), b, i), ...more,
});
const NOTE = 'The page shows what you set here, not what the unit plays. To store, press STORE on the unit.';
const engine = ([key, label, icon, part]) => {
  const params = pageParams(part), layout = GROUPS.map((group) => ({ group }));
  return {
    key, page: label, icon, label, size: SIZE, init: () => start(0), params, name, patchKinds: ['effect'], toCommon, fromCommon, cols: 4, layout, note: NOTE,
    sendAll: { label: 'Send to the unit', title: `Send the algorithm and every setting to ${label.toLowerCase().replace(/[ab]$/, (x) => x.toUpperCase())}. Nothing is stored.`, memory: false, build: (d, ctx) => whole(chan(ctx, part), d) },
    generator: fxGenerator({ params, layout, alg: 'alg', label: 'Algorithm' }),
    toSyx: mark, fromSyx: (msgs) => { const m = msgs.find(isMark); return m ? fromMark(m) : null; },
    slots: slotsOf(part, ROM_ENGINE, {
      note: (b) => (b ? 'Play recalls a USER preset. Its names and settings cannot be shown.' : 'Play recalls a ROM preset. Edit also needs its settings: click Load from firmware.'),
      readable: (b) => b === 0 && !!firmware.whole(), name,
      cannotRead: (b, i) => (b ? 'The numbers of the USER presets are not published. Play recalls them there.' : romPreset(i) ? null : 'The format of the unit\'s presets is not published. Click Load from firmware first.'),
      fetch: async (api, b, i) => { const d = b ? null : romPreset(i); if (!d) throw new Error('The format of the unit\'s presets is not published. For the ROM presets, click Load from firmware.'); await api.send(recall(chan(api.ctx, part), 0, i)); return d; },
    }),
  };
};
const setup = {
  key: 'combi', page: 'Combination and setup', icon: '⚙', label: 'Combination and setup', size: COMBI, mainlib: false, name: () => '', cols: 3,
  init: () => Uint8Array.from(SETUP.map((s) => s[5])), layout: [...new Set(SETUP.map((s) => s[2]))].map((group) => ({ group })),
  params: SETUP.map(([n, key, group, label, range, , help, format], offset) => ({ key, group, label, offset, ...(Array.isArray(range) ? { options: range } : { min: 0, max: range }), ...(format ? { format } : {}), help: `NRPN ${n}. ${help}`.trim(), send: (v, ctx) => nrpn(chan(ctx, 2), n, v) })),
  note: 'The page shows what you set here, not the settings of the unit.',
  sendAll: { label: 'Send settings', title: 'Send every setting on this page. The settings of the unit change for all presets.', memory: true, build: (d, ctx) => SETUP.flatMap(([n], i) => nrpn(chan(ctx, 2), n, d[i])) },
  actions: [{
    label: 'Set channels', title: 'Give the three parts of the unit the channels that this editor uses', run: async (api) => {
      const c = [0, 1, 2].map((p) => chan(api.ctx, p)), text = `Engine A gets channel ${c[0] + 1}, engine B ${c[1] + 1}, the combinations ${c[2] + 1}. This goes to every REV2496 on this output.`;
      if (!await api.confirm('Set the channels of the unit?', text, 'Set channels')) return;
      for (const [i, v] of c.entries()) await api.send(sys(0x7f, 0x22 + i, v)); api.toast('Sent. The unit does not confirm this. Compare the channels on its MIDI page.', 'good', 5000);
    },
  }],
  slots: slotsOf(2, ROM_COMBI, { note: 'Play recalls a combination: its presets for both engines and its routing. The pages of the engines do not change.', readable: () => false, cannotRead: () => 'The format of the combinations is not published. Play recalls them there.' }),
};

// ---------------------------------------------------------------- knobs of the unit move the page
/** Takes the controllers of one channel; gives [NRPN, value] when one is complete. */
function reader() {
  const s = { n: null, hi: 0, high: null };
  return (c, v) => { if (c === 99) { s.hi = v; s.n = null; } else if (c === 98) { s.n = (s.hi << 7) | v; s.high = null; } else if (c === 6) s.high = v; else if (c === 38 && s.n !== null && s.high !== null) return [s.n, (s.high << 7) | v]; return null; };
}
function apply(part, d, [n, v]) {
  if (part < 2) { if (!SETTINGS[n] || !at(d, n) || v > maxOf(algOf(d), n) || get(d, n) === v) return false; return put(d, n, v); }
  const i = SETUP.findIndex((s) => s[0] === n), top = Array.isArray(SETUP[i]?.[4]) ? SETUP[i][4].length - 1 : SETUP[i]?.[4]; if (i < 0 || v > top || d[i] === v) return false; d[i] = v; return true;
}
function opened(g) {
  const read = [reader(), reader(), reader()], keys = ['a', 'b', 'combi'], dirty = new Set(); let timer = null;
  const off = g.transport?.on?.('midi', (raw) => {
    if ((raw[0] & 0xf0) !== 0xb0) return; const part = [0, 1, 2].find((p) => raw[0] === (0xb0 | chan(g.ctx, p))); if (part === undefined) return;
    const got = read[part](raw[1], raw[2]), d = got && g.objectData?.[keys[part]]; if (!d || !apply(part, d, got)) return;
    dirty.add(keys[part]); timer ??= setTimeout(() => { timer = null; for (const k of dirty) g.emit?.('object', k); dirty.clear(); }, 80);
  });
  g.offs?.push(() => { off?.(); clearTimeout(timer); });
}

// ---------------------------------------------------------------- simulator
function simulate() {
  const st = { channel: 0, engines: [start(0), start(0)], combi: setup.init(), recalled: [null, null, null], bank: [0, 0, 0], buffer: [1, 2, 3, 4] }, read = [reader(), reader(), reader()];
  return { state: st, handle(m) {
    const kind = m[0] & 0xf0, part = [0, 1, 2].find((p) => (m[0] & 15) === ((st.channel + p) & 15)); if (kind === 0xf0) {
      if (!isUnit(m) || (m[4] !== 0x7f && m[4] !== ((st.channel + 2) & 15))) return isUnit(m) ? [] : null; const dev = (st.channel + 2) & 15; // (its own test bytes: the real layout of a buffer is not known)
      if (m[6] === 1) return [Uint8Array.from(sys(dev, 2, ...Array.from('REV2496 V1.2', (c) => c.charCodeAt(0))))]; if (m[6] === 0x60 && !m[7] && !m[8]) return [Uint8Array.from(sys(dev, 0x20, 0, 0, st.buffer.length, ...st.buffer))];
      if (isBuffer(m)) st.buffer = Array.from(m.slice(10, -1)); if (m[6] >= 0x22 && m[6] <= 0x24) (st.set ??= [])[m[6] - 0x22] = m[7]; return [];
    } if (part === undefined) return null;
    if (kind === 0xb0) { if (m[1] === 32) st.bank[part] = m[2]; const got = read[part](m[1], m[2]); if (got) apply(part, part < 2 ? st.engines[part] : st.combi, got); return []; }
    if (kind === 0xc0 && m[1] >= 1 && m[1] <= COUNT) { st.recalled[part] = [st.bank[part], m[1]]; if (part < 2 && !st.bank[part] && m[1] <= ALGS.length) st.engines[part] = start(m[1] - 1); return []; }
    return null;
  } };
}

// ---------------------------------------------------------------- definition
const describe = (r) => (isMark(r) ? `${WHO} preset "${name(fromMark(r))}"` : isUnit(r) ? `${WHO} ${r[6] === 0x34 ? 'firmware update' : isBuffer(r) ? 'edit buffer (both engines and the combination)' : nameIn(r) ? `answer "${nameIn(r)}"` : r[6] === 0x20 ? `USER preset (number ${r[7]}, ${r[8]})` : r[6] === 0x21 ? `USER combination (number ${r[7]}, ${r[8]})` : 'message'}` : null);
const base = {
  coverage: 'Edits both engines (14 algorithms with all their settings) and the setup, and recalls presets and combinations. Keeps and puts back what plays. Built from published documents: not checked on hardware or in an emulator. The presets of the unit cannot be read into the pages.',
  unitSetup: [
    { name: 'EDIT A (engine A)', value: 'the MIDI channel of this page', where: 'SETUP key, MIDI page, upper row', need: 'every edit of engine A.', required: true },
    { name: 'EDIT B (engine B)', value: 'the next channel', where: 'SETUP key, MIDI page, upper row', need: 'every edit of engine B.', required: true },
    { name: 'EDIT C (COMBI)', value: 'the channel after that', where: 'SETUP key, MIDI page, upper row', need: 'combinations and the setup page.', required: true },
    { name: 'RECEIVE', value: 'ALL ON', where: 'SETUP key, MIDI page, EDIT C', need: 'edits and Play.', required: true, more: 'PGM+CC is also sufficient. One owner reports that firmware 1.2 took only Compare and Bypass from MIDI.' },
    { name: 'SEND', value: 'PGM+CC', where: 'SETUP key, MIDI page, EDIT B', need: 'knobs of the unit that move the page.' },
  ],
  sysex: { manufacturer: [0x00, 0x20, 0x32], model: PRODUCT }, deviceId: false, identity: false, keyboard: false,
  // the presets by number are left out: which numbers are the USER presets is not published
  requests: [{ label: 'What plays now (both engines and the combination)', bytes: (ctx) => askBuffer(chan(ctx, 2)), accept: isBuffer, timeout: 2000, quiet: 800, seconds: 2 }],
  probe: { bytes: () => askName(0x7f), match: (r) => !!nameIn(r) },
  // assumed, not measured: a recall loads a new algorithm; one setting is four controllers
  minGap: 1, gapAfter: (r) => ((r[0] & 0xf0) === 0xc0 ? 700 : (r[0] & 0xf0) === 0xb0 && r[1] === 38 ? 6 : 0),
  describe, isOwn, isRequest: (r) => isUnit(r) && OK(r) && !isBuffer(r), recognise: isOwn, neverSend, opened, simulate,
  rewriteOnSend: (r, ctx) => (isMark(r) ? whole(chan(ctx, 0), fromMark(r)) : null),
  libraryItems: (msgs) => msgs.map((m, i) => (isMark(m) ? { key: `p${i}`, label: `Preset ${i + 1}`, name: name(fromMark(m)), object: 'a', data: fromMark(m), msgs: [Array.from(m)] }
    : { key: `o${i}`, label: isBuffer(m) ? 'What plays (both engines and the combination)' : isUnit(m) ? `${WHO} message` : 'Other message', name: '', object: null, msgs: neverSend(m) ? [] : [m] })),
  objects: [...PARTS.map(engine), setup],
  midiNotes: [
    'Engine A, engine B and the combinations each have a channel: this editor uses the channel of the page and the next two.',
    'Presets: CC 0 = 0, CC 32 = 0 (ROM) or 1 (USER), then program change 1 to 100. Settings: NRPN (CC 99, 98) with data entry (CC 6, 38), 14 bits.',
    'What plays now can be read and put back (SysEx 60 and 20 with the number 0). This stores nothing. The SysEx device number is the channel of the combinations.',
    'The unit can send a dump from its MIDI page. A dump that comes in replaces the USER presets without a question: this editor never sends one. Do not send one from another program by mistake.',
  ],
};
const def = withFirmware(base, firmware, ['a', 'b']);
export default def;
export const _test = { ALGS, SETTINGS, SETUP, start, fit, get, put, at, maxOf, mark, isMark, fromMark, whole, nrpn, recall, romPreset, findRom, firmware, apply, reader, simulate, same, chan, isBuffer, askBuffer, askName, nameIn, sys };
