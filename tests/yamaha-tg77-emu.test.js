// Yamaha TG77: the editor against the unit's own program, its main EPROM run in the project's emulator (tools/yamaha/tg77_emu.mjs, the EPROM
// in re/; skipped without them). The ROM that takes MIDI is missing: a setting's message is handed to the program's own routine for settings,
// a dump is put into its edit memory. The dump messages themselves go into the program of the SY99, which takes the older units' ones.
// What this can't show: that a TG77 sends and takes them just so, pauses, sound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-tg77.js';
import * as F from '../js/devices/defs/yamaha-tg77-format.js';
import * as F9 from '../js/devices/defs/yamaha-sy99-format.js';
import { SY77_WAVES } from '../js/devices/defs/yamaha-sy99-data.js';
import { paramRange, readParam, writeShown, formatParam } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/yamaha/tg77_emu.mjs', import.meta.url);
const T = existsSync(TOOL) ? await import(TOOL.href) : null, skip = T?.haveRom() ? false : 'no TG77 EPROM or emulator here';
const TOOL99 = new URL('../tools/yamaha/sy99_emu.mjs', import.meta.url), T99 = existsSync(TOOL99) ? await import(TOOL99.href) : null, skip99 = T99?.haveRoms() ? false : 'no SY99 ROMs or emulator here';
const [V, R, M, P, TU, S] = def.objects;
const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : out.length ? [out] : []);
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const by = (o, k) => o.params.find((p) => p.key === k);
const PAGE = 0x50000, VOICE = PAGE + T?.VOICE, MULTI = PAGE + T?.MULTI, SYSTEM = PAGE + T?.SYSTEM, KEYS_AT = PAGE + 0x34e, AFM = PAGE + 0x4f9, AWM = PAGE + 0x9dd, PANS = 0x40800, TUNINGS = 0x40200;

/** Where the bytes of a page are in the unit's memory: [byte, address]. */
function places(kind, d) {
  const run = (at, to, n) => Array.from({ length: n }, (_, i) => [at + i, to + i]);
  if (kind === 'multi') return [...run(0, MULTI, 49), ...run(F.PART_AT, MULTI + F.PART_AT, 112)];
  if (kind === 'system') return run(0, SYSTEM, F.SYSTEM_SIZE);
  const common = [...run(0, VOICE, F.EFFECT + F.FX_SIZE), ...run(0x49, VOICE + 40, 24)];
  if (kind === 'drum') return [...common, ...run(F.KEY_AT, KEYS_AT, F.KEYS * F.KEY_SIZE)];
  let w = 0;
  return [...common, ...[...F.kinds(d)].flatMap((k, e) => [...run(F.mixAt(e), VOICE + 66 + 9 * e, 9), ...(k === 'F' ? run(F.afmAt(e), AFM + 313 * e, 313) : run(F.awmAt(e), AWM + 99 * w++, 99))])];
}
let start = null;
function boot() {
  const u = new T.Tg77();
  if (!start) { u.boot(); start = u.save(); }
  u.load(start);
  const ctx = { deviceId: 0, channel: 0, data: {} };
  const put = (x) => { for (const [i, at] of places(x.kind, x.data)) u.ram[at] = x.data[i]; if (x.kind === 'multi' || x.kind === 'voice' || x.kind === 'drum') u.ram[PAGE + 0xf] = x.kind === 'multi' ? 3 : 1; };
  const send = (out) => list(out).forEach((b) => { const x = F.open(b); if (x) { assert.ok(x.kind); put(x); return; } const c = F.parseChange(b); assert.ok(c && c.group !== undefined); u.set(c.group, c.sub, c.param, c.value); });
  const holds = (kind, d, what) => { const bad = places(kind, d).filter(([i, at]) => u.ram[at] !== d[i]).map(([i, at]) => `${i} ${{ voice: V, drum: R, multi: M, system: S }[kind].params.find((p) => p.offset === i)?.key ?? ''}: ${u.ram[at]} not ${d[i]}`); assert.deepEqual(bad.slice(0, 8), [], what); };
  return { u, ctx, send, holds, bad: [] };
}
const change = (o, x, p, value, d) => { writeShown(d, p, value, x.ctx); const out = list(o.sendParam(p, value, d, x.ctx)); assert.ok(out.every((b) => b.length === 11), p.key); x.send(out); };
const ends = (v) => (v.options ? [v.options.at(-1)[0], v.options[0][0]] : [paramRange(v).max, paramRange(v).min]);

test('TG77 program: both ends of every setting are kept, nothing else moves, and past the end it stops', { skip, timeout: 900000 }, () => {
  let n = 0;
  const x = boot(), sweep = (o, kind, d) => {
    x.send(o.sendAll.build(d, x.ctx)); x.holds(kind, d, kind);
    for (const p of o.params) {
      const v = view(p, d, x.ctx);
      if (v.hidden || v.readOnly || /^(mode|fxmode)$|^fx\dtype$|_bank$|^bank|_alg$|_fb\d$|f\d(type|mode)$/.test(p.key)) continue;
      const before = Uint8Array.from(d);
      for (const value of ends(v)) { change(o, x, p, value, d); x.holds(kind, d, `mode ${d[0]} ${p.key} ${v.label} ${value}`); assert.ok(String(formatParam(v, value)).length); n++; }
      if (/_(nlo|nhi|vlo|vhi)$|^p\d+_on$/.test(p.key)) change(o, x, p, readParam(before, p), d);
    }
  };
  for (const mode of [9, 2, 7, 0]) {
    const d = V.init(); d[F.MODE] = mode;
    for (let e = 0; e < 4; e++) for (const at of [F.afmAt(e) + F.FILTER, F.awmAt(e) + F.AWM_FILTER]) d[at] = d[at + 25] = 1;
    sweep(V, 'voice', d);
  }
  sweep(R, 'drum', R.init());
  const m = M.init(); for (let i = 0; i < 16; i++) m[F.PART_AT + 7 * i] |= F.PART_ON;
  sweep(M, 'multi', m);
  assert.ok(n > 6000, String(n));
  // plain settings: one more than the editor's highest value is not taken
  const d = V.init(); d[F.MODE] = 8; x.send(V.sendAll.build(d, x.ctx));
  for (const p of V.params) {
    const v = view(p, d, x.ctx), max = paramRange(v).max;
    if (v.hidden || v.get || v.options?.length === 128 || /mode$|type$|wave$|bank$|bias|_alg$/.test(p.key) || max >= 127 || (v.bias ?? 0) + max >= 127) continue;
    const at = places('voice', d).find(([i]) => i === p.offset)[1], top = max + (v.bias ?? 0);
    x.u.set(...F.ADDRESS.voice(p.offset), top + 1);
    assert.ok(x.u.ram[at] <= top, `${p.key} ends at ${top}, took ${x.u.ram[at]}`);
    x.u.ram[at] = d[p.offset];
  }
});

test('TG77 program: effects, algorithms, feedback paths, modes, filters', { skip, timeout: 900000 }, () => {
  const x = boot();
  for (const [o, kind] of [[V, 'voice'], [R, 'drum'], [M, 'multi']]) {
    const d = o.init(); x.send(o.sendAll.build(d, x.ctx));
    for (let n = 0; n < 4; n++) for (const [t] of by(o, `fx${n + 1}type`).options.toReversed()) {
      change(o, x, by(o, `fx${n + 1}type`), t, d); x.holds(kind, d, `effect ${n + 1} type ${t}`);
      for (const p of o.params.filter((q) => new RegExp(`^fx${n + 1}(p\\d|bal|lev)$`).test(q.key))) { const v = view(p, d, x.ctx); if (!v.hidden) for (const value of ends(v)) { change(o, x, p, value, d); x.holds(kind, d, `effect ${n + 1} type ${t} ${v.label} ${value}`); } }
    }
    for (const mode of [0, 3, 2, 1]) { change(o, x, by(o, 'fxmode'), mode, d); x.holds(kind, d); }
    const before = Uint8Array.from(d); o.nameField.set(d, 'Az09 {}~!'); x.send(o.nameField.send(d, x.ctx, before)); x.holds(kind, d, 'name');
  }
  const d = V.init(); d[F.MODE] = 4; x.send(V.sendAll.build(d, x.ctx));
  for (let a = 44; a >= 0; a--) {
    for (const [key, value] of [['a2_alg', a], ...[1, 2, 3].map((k) => [`a2_fb${k}`, null])]) { const p = by(V, key); change(V, x, p, value ?? view(p, d, x.ctx).options.at(-1)[0], d); x.holds('voice', d, `algorithm ${a + 1} ${key}`); }
    for (let op = 1; op <= 6; op++) for (const n of [1, 2]) { const p = by(V, `a2_${op}in${n}`), v = view(p, d, x.ctx); if (!v.readOnly) for (const [y] of v.options) { change(V, x, p, y, d); x.holds('voice', d, `algorithm ${a + 1} ${p.key} ${y}`); } }
  }
  for (const f of [1, 2]) for (const t of [1, 0, ...(f === 1 ? [2] : [])]) for (const c of [2, 1, 0]) for (const [k, v] of [[`a1_f${f}type`, t], [`a1_f${f}mode`, c], [`a1_f${f}cut`, 100]]) { change(V, x, by(V, k), v, d); x.holds('voice', d, `${k} ${v}`); }
  for (const s of [1, 0, 2, 0]) { d[F.MODE] = 6; x.send(V.sendAll.build(d, x.ctx)); change(V, x, by(V, 'w2_bank'), s, d); x.holds('voice', d, `wave source ${s}`); }
});

test('TG77 program: system settings, pan tables, micro tunings', { skip }, () => {
  const x = boot(), s = S.init();
  x.send(S.sendAll.build(s, x.ctx));
  for (const p of S.params) { if (p.readOnly) continue; for (const v of ends(p)) { change(S, x, p, v, s); assert.equal(x.u.ram[SYSTEM + p.offset], s[p.offset], p.key); } }
  const b = Uint8Array.from(s); S.nameField[1].set(s, 'Hello'); x.send(S.nameField[1].send(s, x.ctx, b)); assert.equal(String.fromCharCode(...x.u.ram.subarray(SYSTEM + 20, SYSTEM + 25)), 'Hello');
  for (const [o, at, size, msg] of [[P, PANS + F.PAN_SIZE, F.PAN_SIZE, F.panMsg], [TU, TUNINGS + 0x110, F.TUNING_SIZE, F.tuningMsg]]) {
    const d = o.setName(o.init(), 'Mine'), now = () => x.u.ram.slice(at, at + size), tuning = o === TU;
    const all = () => { for (let i = 0; i < size; i += tuning && i < F.TUNING_NAME ? 2 : 1) x.send([msg(x.ctx, 1, d, i)]); };
    const asKept = () => { const y = Uint8Array.from(now()); if (tuning) for (let i = 0; i < 256; i += 2) { const v = (y[i] << 8) | y[i + 1]; y[i] = v >> 7; y[i + 1] = v & 127; } return y; };
    all(); assert.deepEqual(asKept(), d, o.key);
    for (const end of [0, 1]) { for (const p of o.params) { const v = view(p, d, x.ctx); if (!/^f\d+$/.test(p.key)) writeShown(d, p, ends(v)[end], x.ctx); } all(); assert.deepEqual(asKept(), d, `${o.key} ends`); }
  }
});

const plain = (s) => String(s).toLowerCase().replace(/[ =*|\u00b7]/g, '');
/** The page of a number, by its own keys. */
const page = (x, no) => { const K = [0x22, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x2b, 0x2c, 0x2d]; x.u.key(0x1b, ...String(no).split('').map((c) => K[c]), 0x24); assert.ok(x.u.screen()[0].trimEnd().endsWith(String(no)), `page ${no}: ${x.u.screen()[0]}`); };
const SHORT = { 'group 1': 'grp1', 'group 2': 'grp2', '1 + 2': 'both', '1/2 octave': '1/2oct', '1 octave': '1oct', '2 octaves': '2oct', '8 octaves': '8oct' };
const LAST = { 'to C': '+0' };
const said = (v, value) => { const t = String(v.options ? v.options.find(([y]) => y === value)[1] : formatParam(v, value)); return plain(SHORT[t] ?? LAST[t] ?? (v.min < 0 && /^\d/.test(t) ? `+${t}` : t)); };
/** Every value (or a row of them) of a setting on its page: the text stands there after `before`. */
function shown(x, o, d, no, key, before = '', map = (t) => t) {
  const p = by(o, key), keep = readParam(d, p), bad = [];
  assert.ok(p, key);
  for (let i = 0; i <= 300; i++) {
    const v = view(p, d, x.ctx), { min, max } = paramRange(v), many = v.options?.length ?? max - min + 1;
    if (i >= many) break;
    const value = v.options ? v.options[i][0] : min + i;
    writeShown(d, p, value, x.ctx); x.send(o.sendParam(p, value, d, x.ctx)); x.u.draw();
    const seen = plain(x.u.screen().slice(1).join('')), want = before + map(said(v, value));
    if (!seen.includes(want)) bad.push(`${no} ${key} ${value}: "${want}" in ${seen}`);
  }
  x.bad.push(...bad.slice(0, 3));
  writeShown(d, p, keep, x.ctx); x.send(o.sendParam(p, keep, d, x.ctx));
}

test('TG77 program: its display shows the page\'s texts, every value of a setting', { skip, timeout: 1800000 }, () => {
  const x = boot(), d = V.init();
  x.u.key(5, 0x11);
  d[F.MODE] = 8; for (const at of [F.afmAt(0) + F.FILTER, F.awmAt(1) + F.AWM_FILTER]) d[at] = d[at + 25] = 1;
  x.send(V.sendAll.build(d, x.ctx)); x.u.draw();
  const element = (n) => x.u.key(5, n === 2 ? 0x13 : 0x12);
  const PAGES = [
    [202, 'volume', 'totalvoicevolume'], [203, 'e1_det', 'element1afm'], [204, 'e2_shift', 'element2awm'], [205, 'e1_nlo', 'element1afm'], [206, 'e1_vlo', 'element1afm'], [208, 'e1_out', 'element1afm'], [209, 'random', 'randompitchdepth'], [210, 'ptime', 'portamentotime'],
    [221, 'tuning', 'select', (t) => `-${t.replace('user', '')}`], [221, 'e1_mt', 'element1afm'], [225, 'bend', 'pitchbendwheel'], [225, 'atb', 'aftertouchpitchbend'], [276, 'port', 'individualoutputport'],
    [226, 'c75', 'pitch20', (t) => control(t)], [226, 'c77', 'amplitude0', (t) => control(t)], [226, 'c79', 'filter0', (t) => control(t)], [227, 'c81', 'panlfo0', (t) => control(t)], [227, 'c85', 'panbias0', (t) => control(t)], [228, 'c87', 'egbiasdepth0', (t) => control(t)], [228, 'c83', 'cutoffdepth0', (t) => control(t)], [228, 'c89', 'vollowlimit0', (t) => (t.startsWith('cc7m') ? '007limitignored!' : control(t))],
    [226, 'c75r', 'pitch'], [227, 'c81r', 'panlfo'], [227, 'c85r', 'panbias'], [228, 'c83r', 'cutoffdepth'], [228, 'c87r', 'egbiasdepth'],
  ];
  const control = (t) => { const m = /^cc(\d+)(.*)$/.exec(t); return t === 'off' ? '000non-assignedno.' : m ? `${m[1].padStart(3, '0')}${m[2] || (m[1] > 31 && m[1] < 64 ? 'non-assignedlsb' : 'non-assignedno.')}` : t; };
  d.set([0, 0], 0x57); d.set([0, 0], 0x59); x.send(V.sendAll.build(d, x.ctx));
  for (const [no, ...rest] of PAGES) { page(x, no); shown(x, V, d, no, ...rest); }
  element(1);
  for (const [no, ...rest] of [
    [235, 'a1_1wave', 'waveform'], [235, 'a1_1det', 'detune'], [235, 'a1_1ph', 'initphase'], [235, 'a1_1sync', 'phasesync'], [235, 'a1_1fix', 'freqmode'], [236, 'a1_1ht', 'ht'], [236, 'a1_1r2', 'r2'], [237, 'a1_1l1', 'l1'], [237, 'a1_1slp', 'slp', (t) => t.replace('stage', 's')], [241, 'a1_1lev', 'op1outputlevel'],
    [244, 'a1_lwave', 'wave'], [244, 'a1_lspd', 'speed'], [244, 'a1_ldly', 'delay'], [244, 'a1_lph', 'initphase'], [244, 'a1_lpm', 'pmoddepth'], [244, 'a1_lam', 'amoddepth'], [244, 'a1_lfm', 'fmoddepth'],
    [245, 'a1_swave', 'wave'], [245, 'a1_smode', 'mode'], [245, 'a1_stime', 'time'], [245, 'a1_sspd', 'speed'], [245, 'a1_spm', 'pmoddepth'], [246, 'a1_prng', 'pegrange'], [246, 'a1_prs', 'ratescaling'], [246, 'a1_pvel', 'velocitysw'], [247, 'a1_pl0', 'l0'], [247, 'a1_prr', 'rr'],
    [249, 'a1_f1cut', 'filter1lpf'], [249, 'a1_f1mode'], [249, 'a1_res', 'resonance'], [249, 'a1_fvel', 'velocitysens'], [249, 'a1_fmod', 'lfocutoffsens'], [250, 'a1_f1bp1', 'bp1'], [250, 'a1_f1of4', '', (t) => t], [252, 'a1_f1r1', 'r1'], [252, 'a1_f1rs', 'rs'], [253, 'a1_f1l0', 'l0'],
  ]) { page(x, no); shown(x, V, d, no, ...rest); }
  // a frequency as a ratio and in Hz, by the page
  page(x, 235);
  for (const fix of [0, 1]) { change(V, x, by(V, 'a1_1fix'), fix, d); for (const c of [0, 1, 2, 4]) for (const f of [0, 1, 37, 99]) { change(V, x, by(V, 'a1_1crs'), c, d); change(V, x, by(V, 'a1_1fine'), f, d); x.u.draw(); const s = x.u.screen()[4], seen = Number(/Coarse =\s*([\d.]+)/.exec(s)[1]), t = /\((?:x )?([\d.]+)/.exec(formatParam(view(by(V, 'a1_1fine'), d, x.ctx), f))[1]; assert.ok(Math.abs(seen - t) <= Math.max(0.0011, 0.006 * seen), `fixed ${fix} ${c} ${f}: ${t}, ${s}`); } }
  element(2);
  for (const [no, ...rest] of [[257, 'w2_wave', 'preset'], [257, 'w2_tune', 'frequencyfine'], [257, 'w2_fix', 'frequencymode'], [258, 'w2_amode', 'mode'], [258, 'w2_arr', 'rr'], [260, 'w2_avel', 'velocitysens'], [260, 'w2_ams', 'ampmodsens'], [260, 'w2_pms', 'pitchmodsens'], [261, 'w2_lwave', 'wave'], [262, 'w2_prng', 'pegrange'], [265, 'w2_f1cut', 'filter1lpf']]) { page(x, no); shown(x, V, d, no, ...rest); }
  assert.deepEqual(x.bad, []);
  // the effects: every type, every value of every setting
  const FX = { 'low pass': 'l.p.f.', 'high pass': 'h.p.f.', 'distortion / reverb balance': 'dist&revbalance', left: 'lch', right: 'rch', 'distortion level': 'dist.level', 'feedback delay time': 'fbdelaytime' };
  const bad = [];
  let seen = 0;
  for (let n = 0; n < 4; n++) {
    const type = by(V, `fx${n + 1}type`), first = 213 + 2 * n;
    for (const [t, name] of type.options) {
      change(V, x, type, t, d); page(x, first); x.u.draw();
      if (!plain(x.u.screen().join('')).includes(plain(name).replace(/^(\d+)/, (m) => `effecttype${m.padStart(2, '0')}:`))) bad.push(`${name}: ${x.u.screen()[3]}`);
      if (!t) continue;
      page(x, first + 1);
      for (let i = 0; i < 4; i++) {
        const p = by(V, `fx${n + 1}p${i + 1}`), v = p && view(p, d, x.ctx);
        if (!v || v.hidden) continue;
        const { min, max } = paramRange(v);
        for (let value = min; value <= max; value += n === 1 || n === 3 ? 7 : 1) {
          change(V, x, p, value, d); x.u.draw(); seen++;
          const row = plain(x.u.screen()[3 + i]).replace('khz', 'khz').replace(/([+-])0(\d)/, '$1$2').replace(/sec$/, 's').replace(/mod\./, 'mod'), label = plain(v.label).replace(/^left/, 'lch').replace(/^right/, 'rch');
          const names = [label, plain(FX[v.label.toLowerCase()] ?? ''), label.replace('distortion', 'dist.')].filter(Boolean), text = v.label === 'Direction' ? 'l' : plain(v.options ? v.options.find(([y]) => y === value)[1] : formatParam(v, value));
          if (!names.some((a) => row.startsWith(a)) || !(v.label === 'Direction' || row.replace(/\+0(db)?$/, '0$1').endsWith(text))) bad.push(`${name} ${v.label} ${value} "${text}": ${row}`);
        }
      }
    }
  }
  assert.deepEqual(bad.slice(0, 8), []);
  assert.ok(seen > 4000, `${seen} values`);
});

test('TG77 program: the multi, drum set and system pages', { skip, timeout: 900000 }, () => {
  const x = boot(), m = M.init();
  x.u.key(1, 5); x.send(M.sendAll.build(m, x.ctx));
  for (const [no, ...rest] of [[402, 'p1_vol'], [404, 'p1_tune', '01'], [406, 'p1_shift', '01'], [408, 'p1_pan', '01', (t) => (t === 'voice' ? 'vc' : t === 'c' ? '+0' : t.replace('l', '-').replace('r', '+'))], [410, 'p1_out', '01output'], [423, 'p1_port', '01ind.out'], [401, 'p1_voice', '-', (t) => t.slice(1)]]) { page(x, no); shown(x, M, m, no, ...rest); }
  assert.deepEqual(x.bad, []);
  const s = S.init(), z = boot();
  z.u.key(4); z.send(S.sendAll.build(s, z.ctx));
  for (const [no, ...rest] of [[801, 'trans', 'noteshift'], [801, 'tune', 'finetuning'], [802, 'curve', '', (t) => `(${t.replace(/(\d)$/, '-$1')}`], [804, 'confirm', 'editconfirm'], [807, 'rx', 'voicereceivech'], [807, 'notes', 'noteon/off'], [807, 'protect', 'bulkprotect'], [808, 'prog', 'programchange']]) { page(z, no); shown(z, S, s, no, ...rest); }
  assert.deepEqual(z.bad, []);
  const r = R.init();
  const y = boot(); y.u.key(5, 0x11); y.send(R.sendAll.build(r, y.ctx)); y.u.draw(); y.u.key(5, 0x11); page(y, 274);
  for (const row of [['wave36', 'preset'], ['vol36', 'level'], ['shift36', 'noteshift'], ['tune36', 'finetune'], ['alt36', 'alternate'], ['out36', 'outputgroup'], ['port36', 'ind.outport'], ['pan36', 'staticpan', (t) => (t === 'c' ? '+0' : t.replace('l', '-').replace('r', '+'))]]) shown(y, R, r, 274, ...row);
  assert.deepEqual(y.bad, []);
});

test('SY99 OS: takes the TG77 dumps as an older unit\'s, every byte in its place', { skip: skip99, timeout: 300000 }, () => {
  const m = new T99.Sy99({ fill: true }), sim = def.simulate(), ctx = { deviceId: 0 };
  m.run(6e6); m.ram[0x40000 + F9.DEVICE_AT] = 1; m.ram[0x40000 + F9.PROTECT_AT] = 0; m.ms(1500);
  const wave = (d, at) => { const b = d.slice(at, at + 2), w = SY77_WAVES[b[1]]; return [w > 255 ? 4 : 0, w & 255]; };
  const cases = [...Array.from({ length: 10 }, (_, mode) => { const v = F.setName(V.init(), `Mode ${mode}`); v[F.MODE] = mode; [...F.kinds(v)].forEach((k, e) => { if (k === 'W') v[F.awmAt(e) + 1] = 9 * mode + e; }); return ['voice', v]; }), ['drum', sim.mem.voices[62]], ['multi', sim.mem.multis[2]]];
  for (const [kind, d] of cases) {
    const no = kind === 'multi' ? 5 : 60;
    m.talk(F.dumpMsg(ctx, kind, F.INTERNAL, no, d), 0); m.ms(1500); m.out = [];
    m.talk(F9.askDump(ctx, kind, F.INTERNAL, no), 0); m.ms(2500);
    const msgs = []; for (let i = m.out.indexOf(0xf0); i >= 0; i = m.out.indexOf(0xf0, i + 1)) msgs.push(m.out.slice(i, m.out.indexOf(0xf7, i) + 1).filter((x) => x < 0xf8));
    const [x] = F9.things(msgs), now = x?.data, bad = [], same = (at, from, n) => { for (let i = 0; i < n; i++) if (now[at + i] !== d[from + i]) bad.push(`${from + i}: ${d[from + i]}, there ${now[at + i]}`); };
    assert.equal(x?.kind, kind);
    if (kind === 'multi') { same(0, 0, 20); for (let i = 0; i < 16; i++) same(F9.PART_AT + 10 * i, F.PART_AT + 7 * i, 7); } else { same(0, 0, 11); same(0x49, 0x49, 22); }
    if (kind === 'voice') [...F.kinds(d)].forEach((k, e) => { same(F9.mixAt(e), F.mixAt(e), 9); if (k === 'F') { same(F9.afmAt(e), F.afmAt(e), 313); return; } same(F9.awmAt(e) + 2, F.awmAt(e) + 2, 97); assert.deepEqual([...now.slice(F9.awmAt(e), F9.awmAt(e) + 2)], wave(d, F.awmAt(e)), 'the same wave'); });
    if (kind === 'drum') for (let i = 0; i < F.KEYS; i++) { const at = F9.KEY_AT + F9.KEY_SIZE * F9.noteKey(F.FIRST_KEY + i), from = F.KEY_AT + F.KEY_SIZE * i; same(at, from, 1); same(at + 3, from + 3, 4); assert.deepEqual([...now.slice(at + 1, at + 3)], wave(d, from + 1)); }
    assert.deepEqual(bad.slice(0, 8), [], `${kind} ${d[0]}`);
  }
});
