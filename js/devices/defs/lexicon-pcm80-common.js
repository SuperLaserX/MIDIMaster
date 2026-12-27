// The editor of the Lexicon PCM 80 and PCM 81 (one definition for each: lexicon-pcm80.js, lexicon-pcm81.js). Records, texts and messages are
// in lexicon-pcm80-format.js, the algorithms in lexicon-pcm80-data.js. Protocol, what is blocked, what was checked: docs/devices/lexicon-pcm80.md.
import * as F from './lexicon-pcm80-format.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { fxGenerator } from './fx-generator.js';
import { blockChain } from './fx-blocks.js';
import { partsDump } from '../generic/partsdump.js';

const { parse, range, clamp, ALGO, EXTRA, NONE, PATCHES, POINTS, T } = F;
const devOf = (ctx) => (ctx?.deviceId ?? 0) & 127, U8 = (l) => Uint8Array.from(l);
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]), sameProgram = (a, b) => !!a && !!b && same(F.plain(a), F.plain(b));
const list = (...t) => t.map((x, v) => [v, x]), CARDS = 10, STEPS = 10, CHAINS = 10, MAPS = 2, SETUPS = 5;
const EFFECT = ['Controls', 'Sub mixer', 'Levels', 'Delay time', 'Glide', 'Chorus', 'Pitch', 'Feedback', 'Filters', 'Resonance', 'Panning'], REVERB = ['Reverb design', 'Reverb time'], MODS = ['LFO', 'AR envelope', 'Envelopes', 'Switch 1', 'Switch 2', 'Latch', 'Tempo', 'Tap', 'ADJUST'];
const WHAT = {
  0: 'plate reverb with four voices of delay', 1: 'chamber reverb with four voices of delay', 2: 'reverb with an endless decay and four voices of delay', 3: 'reverb of a set length and four voices of delay', 4: 'concert hall with four voices of delay', 5: 'six delays with filters into a reverb', 6: 'glide delays and six delays into a hall', 7: 'six chorus voices beside a reverb', 8: 'six resonators, tuned by MIDI notes, into a plate', 9: 'six resonators, tuned to a scale, into a plate',
  35: 'two pitch shifters with delay, and a chamber', 36: 'two pitch shifters with delay, and a plate', 37: 'two pitch shifters with delay, and an inverse reverb', 40: 'stereo pitch shifter and a chamber', 49: 'four pitch shifters into a hall', 50: 'varispeed correction and a chamber', 56: 'pitch correction into a chamber',
};
const four = (tail) => ['IN', { label: '4 delays', sub: 'level, feedback, pan' }, { label: 'Diffusion' }, tail, { label: 'Post delay' }, 'Mix', 'OUT'], dual = (tail) => ['IN', { label: 'Sub mixer', sub: 'sends, routing' }, { label: '2 pitch shifters' }, { label: '2 delays', sub: 'feedback, pan' }, tail, 'Mix', 'OUT'];
const CHAIN = {
  0: four('Plate'), 1: four('Chamber'), 2: four({ label: 'Reverb', sub: 'infinite decay' }), 3: four({ label: 'Inverse', sub: 'duration, slopes' }), 4: four('Concert hall'), 5: ['IN', { label: '6 delays', sub: 'high and low cut' }, { label: 'Pan' }, 'Chamber', 'Mix', 'OUT'], 6: ['IN', { label: 'Glide', sub: 'A and B delays' }, { label: '6 delays', sub: 'cross feedback' }, 'Diffusion', 'Hall', 'Mix', 'OUT'],
  7: ['IN', { label: '6 chorus voices', sub: 'delay, depth, rate' }, { label: 'Plate', sub: 'beside the chorus' }, 'High cut', 'Mix', 'OUT'], 8: ['IN', { label: '6 delays' }, { label: '6 resonators', sub: 'MIDI notes' }, 'Plate', 'Mix', 'OUT'], 9: ['IN', { label: '6 delays' }, { label: '6 resonators', sub: 'scale and key' }, 'Plate', 'Mix', 'OUT'],
  35: dual('Chamber'), 36: dual('Plate'), 37: dual('Inverse'), 40: ['IN', { label: 'Sub mixer', sub: 'sends, routing' }, { label: 'Stereo shifter' }, 'Chamber', 'Mix', 'OUT'], 49: ['IN', { label: '4 pitch shifters' }, { label: '4 delays', sub: 'cross feedback' }, 'Hall', 'Mix', 'OUT'], 50: ['IN', { label: 'Sub mixer', sub: 'sends, routing' }, { label: 'Varispeed' }, 'Chamber', 'Mix', 'OUT'], 56: ['IN', { label: 'Pitch correction' }, { label: 'Shift' }, { label: 'Filters' }, 'Chamber', 'Mix', 'OUT'],
};
const HELP = { Mix: 'The unit uses it only while Mix mode is Program (Settings)', Link: 'On: the size sets the reverb time and the spread too', 'Mid decay': 'With the link on, the size changes it too', Clear: 'On: the delays are silent', 'Glide response': 'How fast a delay follows a change', Infinite: 'On: the reverb does not end', Note: 'The note that the resonators take', Tracking: 'Fast follows quick notes, slow gives fewer errors' };

export function makeDefinition({ model, id, unitSetup, coverage, midiNotes }) {
  const m = F.MODELS[model], NAME = `PCM ${model}`, R = m.user, unit = { undo: [] };
  const msg = (type, ctx, ...a) => type(m, devOf(ctx), ...a), read = (raw) => parse(raw, m);
  const bankName = (b) => (b === R ? 'Register' : b > R ? `Card ${b - R - 1}` : `P${b}`), place = (b, n) => `${bankName(b)}${b === R ? ' ' : '.'}${n}`;
  const PROGRAMS = [...m.factory.flatMap((l, b) => l.map(([t], n) => [b << 7 | n, `P${b}.${n} ${t}`])), ...range(50).map((n) => [R << 7 | n, `Register ${n}`])], KNOWN = new Set(PROGRAMS.map(([v]) => v));
  const programText = (v) => place(v >> 7, v & 127), withPresent = (l, v) => (l.some(([x]) => x === v) ? l : [...l, [v, programText(v)]]);

  // ---------------------------------------------------------------- reading
  const OLD = `This ${NAME} has software 1.00. The editor needs software 1.10.`, EMPTY = 'The unit has nothing there.';
  /** Asks and waits for the answer. The unit says 7C when it has nothing at that place. */
  async function ask(api, bytes, ok, { timeout = 2500, tries = 2, nak = true } = {}) {
    for (let i = 1; ; i++) {
      let r; try { r = await api.g.client.request(U8(bytes), { match: (_m, raw) => { const x = read(raw); return !!x && (x.kind === 'old' || (nak && x.kind === 'nak') || (x.ok && ok(x))); }, timeout }); } catch (err) { if (err?.cancelled || i >= tries) throw err; continue; }
      const x = read(r.raw ?? r); if (x.kind === 'old') throw new Error(OLD); if (x.kind === 'nak') { if (i < tries && bytes[6] === NONE) continue; const e = new Error(EMPTY); e.empty = true; throw e; } return x;
    }
  }
  const askProgram = async (api, b = NONE, n = NONE) => (await ask(api, msg(F.request, api.ctx, T.program, b, n), (x) => x.kind === 'program' && x.bank === b && x.n === n, { tries: b === NONE ? 5 : 2 })).data;
  const askValue = async (api, cls, i) => (await ask(api, msg(F.request, api.ctx, T.value, cls, i), (x) => x.kind === 'value' && x.cls === cls && x.i === i)).value;
  const askSetup = async (api, n = NONE) => (await ask(api, msg(F.request, api.ctx, T.setup, n), (x) => x.kind === 'setup' && x.n === n)).data;
  const askMap = async (api, n) => (await ask(api, msg(F.request, api.ctx, T.map, n), (x) => x.kind === 'map' && x.n === n)).data;
  const askChains = async (api) => (await ask(api, msg(F.request, api.ctx, T.chains, 0), (x) => x.kind === 'chains')).data;
  const askBanks = async (api) => (await ask(api, msg(F.request, api.ctx, T.config), (x) => x.kind === 'config')).banks;

  // ---------------------------------------------------------------- sending, stores, Put back
  function gapAfter(b) {
    const x = parse(b); if (!x) return 0;
    if (x.kind === 'program') return x.bank === NONE ? 1500 : 250; if (x.kind === 'load') return 1500; // the signal processor takes the program
    if (x.kind === 'setup' || x.kind === 'map' || x.kind === 'chains') return 150; return x.kind === 'request' ? 0 : 12;
  }
  /** What a message replaces in the memory: the request that reads it, and its name. */
  function target(x) {
    if (!x?.ok) return null; const t = (type, name, a = x.n, b = 0) => ({ type, a, b, name, kind: x.kind });
    if (x.kind === 'program' && x.bank !== NONE) return t(T.program, place(x.bank, x.n), x.bank, x.n); if (x.kind === 'setup' && x.n !== NONE) return t(T.setup, `Setup ${x.n}`);
    if (x.kind === 'map') return t(T.map, `Program map ${x.n}`); if (x.kind === 'chain') return t(T.chain, `Chain ${x.n}`); return null;
  }
  const askRaw = async (api, t) => { let got; await ask(api, msg(F.request, api.ctx, t.type, t.a, t.b), (x) => { const y = target(x); if (!y || y.type !== t.type || y.a !== t.a || y.b !== t.b) return false; got = x; return true; }); return got; };
  const rawOf = (ctx, x) => ({ program: () => msg(F.programMessage, ctx, x.data, x.bank, x.n), setup: () => msg(F.setupMessage, ctx, x.data, x.n), map: () => msg(F.mapMessage, ctx, x.n, x.data), chain: () => msg(F.chainMessage, ctx, x.n, x.data) })[x.kind]();
  const kept = (a, b) => (a.kind === 'program' ? sameProgram(a.data, b.data) : a.kind === 'setup' ? same(settled(a.data), settled(b.data)) : same(a.data, b.data));
  const settled = (d) => { const o = U8(d); for (const i of FIXED) F.setWord(o, 9 + 2 * i, 0); return o; };
  const storesOf = (msgs) => msgs.map((raw) => read(raw)).filter((x) => target(x));
  async function beforeWrite(api, msgs) {
    const l = storesOf(msgs); if (!l.length) return true;
    const old = []; for (const x of l) { try { old.push(await askRaw(api, target(x))); } catch (err) { if (!err?.empty) throw err; } }
    if (old.length) { unit.undo.push(old); unit.undo.splice(0, unit.undo.length - 20); } return true;
  }
  async function afterSend(api, msgs) {
    const lost = [], unread = []; for (const x of storesOf(msgs)) { const t = target(x); try { if (!kept(x, await askRaw(api, t))) lost.push(t.name); } catch (err) { (err?.empty ? lost : unread).push(t.name); } } return { lost, unread };
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
    run: async (api) => {
      const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
      const bad = [];
      for (const x of last) { const raw = U8(rawOf(api.ctx, x)); await api.g.client.send(raw, { gapAfter: gapAfter(raw) }); if (!kept(x, await askRaw(api, target(x)))) bad.push(target(x).name); }
      if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); return false; }
      unit.undo.pop(); api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
    },
  };

  // ---------------------------------------------------------------- program: parameters of the algorithms
  const values = (p, d) => (p.text < 0 ? null : (p.max <= 200 ? F.texts(p.text).map((t, v) => [v, t]) : null));
  const programNow = (d, ctx) => [msg(F.programMessage, ctx, d)], patchNow = (d, ctx, l) => l.map((p) => msg(F.patchMessage, ctx, d, p));
  const merged = new Map(); // the same parameter of several algorithms is one control
  for (const id of m.algs) { const a = ALGO[id], order = new Map(a.matrix.flatMap(([, l]) => l).map((i, k) => [i, k])); for (const p of a.used) { const e = merged.get(p.sig) ?? { p, algs: new Set(), order: order.get(p.i) ?? p.i }; e.algs.add(id); merged.set(p.sig, e); } }
  const groupRank = (g) => [...EFFECT, ...REVERB, ...MODS].indexOf(g), sectionOf = (g) => (REVERB.includes(g) ? 'reverb' : MODS.includes(g) ? 'mods' : 'effect');
  const algParams = [...merged.values()].sort((a, b) => groupRank(a.p.group) - groupRank(b.p.group) || a.order - b.order || a.p.i - b.p.i).flatMap(({ p, algs }, k) => {
    const key = `v${p.i}_${k}`, off = (d) => !algs.has(d[2]), base = { section: sectionOf(p.group), group: p.group, offset: F.offsetOf(p.i), size: 2, get: (d) => F.valueOf(d, p.i) }, opts = values(p), noise = p.label === 'Size' || p.label === 'Link' ? { relayout: true } : {};
    const send = (_v, ctx, d) => [msg(F.valueMessage, ctx, 1, p.i, F.valueOf(d, p.i), F.isBeat(d, p.i))], own = { ...base, key, label: p.label, ...noise, help: HELP[p.label] ?? '', set: (d, v) => F.setValue(d, p.i, clamp(v, 0, p.max)), send };
    const value = opts ? { ...own, options: opts, ...(p.max > 130 ? { control: 'list' } : {}), dynamic: (d) => ({ hidden: off(d) || F.isBeat(d, p.i) }) }
      : { ...own, min: 0, max: p.max, input: 'number', format: (v) => (p.text < 0 ? String(v) : F.textOf(p, v)), dynamic: (d) => ({ hidden: off(d) || F.isBeat(d, p.i), ...(p.text < 0 && !off(d) ? { format: (v) => F.textOf(p, v, d) } : {}) }) };
    if (!p.beat) return [value];
    const rate = /Rate/.test(p.label), hidden = (d) => ({ hidden: off(d) || !F.isBeat(d, p.i) }), half = (what, n, get, put, help) => ({ ...base, key: `${what}${p.i}_${k}`, label: `${p.label}: ${n}`, min: 1, max: 24, input: 'number', get: (d) => clamp(get(F.valueOf(d, p.i)), 1, 24), set: (d, v) => F.setValue(d, p.i, put(F.valueOf(d, p.i), v), 1), send, help, dynamic: hidden });
    return [
      { ...base, key: `t${p.i}_${k}`, label: `${p.label}: follows`, size: 1, offset: F.offsetOf(p.i) - 1, options: [[0, rate ? 'Its own speed' : 'Its own time'], [1, 'The tempo']], relayout: true, help: 'With the tempo, you set how many fit into how many beats', get: (d) => (F.isBeat(d, p.i) ? 1 : 0),
        set: (d, v) => { if (F.isBeat(d, p.i) === !!v) return; F.setValue(d, p.i, v ? F.ratio(1, 1) : F.valueOf(F.startProgram(d[2]), p.i), v); F.refitPatches(d, p.i); }, send: (_v, ctx, d) => [...send(0, ctx, d), ...patchNow(d, ctx, range(PATCHES).filter((n) => F.patchOf(d, n).i === p.i))], dynamic: (d) => ({ hidden: off(d) }) },
      value, half('e', rate ? 'cycles' : 'echoes', F.echoesOf, (w, v) => F.ratio(v, clamp(F.beatsOf(w), 1, 24)), rate ? 'So many cycles' : 'So many echoes'), half('b', 'beats', F.beatsOf, (w, v) => F.ratio(clamp(F.echoesOf(w), 1, 24), v), 'in so many beats'),
    ];
  });
  // settings of the program that no algorithm owns
  const SOURCES = F.texts(EXTRA[9].text).map((t, v) => [v, t.replace(/^\((\d+)\) (.*)$/, (_x, n, name) => (/^Ctl/.test(name) ? `Controller ${Number(n)}` : `Controller ${Number(n)} ${name}`)).replace(/^MIDI (.*)$/, 'MIDI $1').replace(/^Int (On|Off)$/, '$1').replace(/^Int(ernal)? /, 'Internal ')]).filter(([, t]) => t !== 'Int' && t.trim() && t !== 'Internal'), SOURCE = new Set(SOURCES.map(([v]) => v)), sources = (v) => (SOURCE.has(v) ? SOURCES : [...SOURCES, [v, `Source ${v}`]]);
  const XLABEL = ['Tempo', 'Threshold', 'Threshold', 'Threshold', 'Low threshold', 'High threshold', 'Trigger source', 'Trigger source', 'Trigger source', 'Source', 'Duration', 'Beat value', 'Average', 'Lowest value', 'Highest value'];
  const XHELP = { 0: 'The unit uses it only while Tempo mode is Program (Settings)', 9: 'The latch is a source for patches: on above the high threshold, off below the low one', 10: 'The beats between two taps', 11: 'The note that is one beat', 12: 'How many taps make the tempo' };
  const extraParams = EXTRA.map((x) => ({ key: `x${x.i}`, section: 'mods', group: x.group, label: XLABEL[x.i], offset: F.extraAt(x.i), size: 2, get: (d) => F.word(d, F.extraAt(x.i)), set: (d, v) => F.setWord(d, F.extraAt(x.i), clamp(v, 0, x.max)), send: (v, ctx) => [msg(F.valueMessage, ctx, 2, x.i, v)], help: XHELP[x.i] ?? '',
    ...(x.i === 0 ? { min: 0, max: 360, input: 'number', format: (v) => `${v + 40} BPM` } : x.max === 255 ? { options: SOURCES, control: 'list', dynamic: (d) => ({ options: sources(F.word(d, F.extraAt(x.i))) }) } : x.max === 127 ? { min: 0, max: 127, input: 'number' } : { options: F.texts(x.text).map((t, v) => [v, t]) }) }));
  const knobParam = { key: 'adjust', section: 'mods', group: 'ADJUST', label: 'Present value', offset: 25, min: 0, max: 127, input: 'number', send: (v, ctx) => [F.message(m, devOf(ctx), T.adjust, v)], help: 'The ADJUST knob of the front panel. It is a source for patches' };
  // the ten patches
  const algList = m.algs.map((n) => [n, ALGO[n].name]);
  const targets = Object.fromEntries(m.algs.map((n) => [n, [[-1, 'Nothing'], ...ALGO[n].used.map((p) => [p.i, `${p.group}: ${p.label}`])]])), anyTarget = targets[m.algs[0]];
  const patchParams = range(PATCHES).flatMap((n) => {
    const base = { section: 'patches', group: `Patch ${n}`, offset: F.patchAt(n) }, now = (d) => F.patchOf(d, n), tgt = (d) => ALGO[d[2]]?.params[now(d).i], send = (_v, ctx, d) => patchNow(d, ctx, [n]), change = (d, f) => { const x = now(d); f(x); F.putPatch(d, n, x); };
    return [
      { ...base, key: `src${n}`, label: 'Source', options: SOURCES, control: 'list', get: (d) => now(d).src, set: (d, v) => change(d, (x) => { x.src = v; }), send, help: 'What moves the setting', dynamic: (d) => ({ options: sources(now(d).src) }) },
      { ...base, key: `dst${n}`, label: 'Setting', options: anyTarget, control: 'list', relayout: true, get: (d) => now(d).i, set: (d, v) => { if (now(d).i !== v) change(d, (x) => { x.i = v; x.points = v < 0 ? [] : F.freshPoints(d, v); }); }, send, help: 'The setting that moves', dynamic: (d) => ({ options: targets[d[2]] ?? anyTarget }) },
      { ...base, key: `num${n}`, label: 'Points', options: range(POINTS + 1).slice(1).map((v) => [v, String(v)]), relayout: true, get: (d) => Math.max(1, now(d).points.length), set: (d, v) => change(d, (x) => { while (x.points.length > v) x.points.splice(-1); while (x.points.length < v) x.points.push([...(x.points.at(-1) ?? [0, 0])]); }), send, help: 'Between two points the setting moves in a straight line', dynamic: (d) => ({ hidden: now(d).i < 0 }) },
      ...range(POINTS).flatMap((k) => { const shown = (d) => now(d).points.length > k; return [
        { ...base, key: `x${n}_${k}`, label: `${k + 1}: source at`, min: 0, max: 127, input: 'number', get: (d) => now(d).points[k]?.[0] ?? 0, set: (d, v) => change(d, (x) => { if (x.points[k]) x.points[k][0] = v; }), send, dynamic: (d) => ({ hidden: !shown(d) }) },
        { ...base, key: `y${n}_${k}`, label: `${k + 1}: setting at`, min: 0, max: 0xffff, input: 'number', get: (d) => now(d).points[k]?.[1] ?? 0, set: (d, v) => change(d, (x) => { if (x.points[k]) x.points[k][1] = v; }), send, dynamic: (d) => { const t = shown(d) ? tgt(d) : null; return !t || F.isBeat(d, t.i) ? { hidden: true } : { hidden: false, max: t.max, format: (v) => F.textOf(t, v, d) }; } },
        { ...base, key: `z${n}_${k}`, label: `${k + 1}: beats`, options: RATIOS, control: 'list', get: (d) => now(d).points[k]?.[1] ?? 33, set: (d, v) => change(d, (x) => { if (x.points[k]) x.points[k][1] = v; }), send, dynamic: (d) => { const t = shown(d) ? tgt(d) : null; return { hidden: !t || !F.isBeat(d, t.i) }; } },
      ]; }),
    ];
  });
  const softs = Object.fromEntries(m.algs.map((n) => [n, F.softList(ALGO[n])])), SOFT_ANY = range(256).map((v) => [v, v === NONE ? 'Nothing' : `${(v >> 4).toString(16).toUpperCase()}.${v & 15}`]);
  const softParams = range(F.SOFT).map((n) => ({ key: `soft${n}`, section: 'soft', group: 'Soft row', label: `Place ${n}`, offset: 26 + n, options: SOFT_ANY, control: 'list',
    // The unit takes only columns 0 to 6 one by one: another place goes with the whole program.
    send: (v, ctx, d) => (v !== NONE && (v & 15) > 6 ? programNow(d, ctx) : [msg(F.softMessage, ctx, n, v)]), dynamic: (d) => { const l = softs[d[2]] ?? SOFT_ANY; return { options: l.some(([v]) => v === d[26 + n]) ? l : [...l, SOFT_ANY[d[26 + n]]] }; } }));
  const params = [
    { key: 'algorithm', section: 'effect', group: 'Program', label: 'Algorithm', offset: 2, options: algList, relayout: true, help: 'Another algorithm starts with settings of the editor, without patches', set: (d, v) => { if (d[2] !== v && ALGO[v]) { const k = F.knobOf(d); d.set(F.startProgram(v, F.nameOf(d))); F.setKnob(d, k); } }, send: (_v, ctx, d) => programNow(d, ctx) },
    ...algParams, ...extraParams, knobParam, ...patchParams, ...softParams,
  ];
  const isProgram = (x) => x?.kind === 'program' && x.ok && x.data.length === F.PROGRAM && m.algs.includes(x.data[2]);
  /** A change on the panel arrives as one value (Automation on). */
  function receive(raw, d) {
    const x = read(raw); if (isProgram(x) && x.bank === NONE) return U8(x.data); if (!d || !x?.ok || !ALGO[d[2]]) return null; const o = U8(d);
    if (x.kind === 'value' && x.cls === 1 && ALGO[d[2]].params[x.i]) { const p = ALGO[d[2]].params[x.i]; F.setValue(o, x.i, x.beat ? x.value : Math.min(p.max, x.value), x.beat); F.refitPatches(o, x.i); return o; }
    if (x.kind === 'value' && x.cls === 2 && EXTRA[x.i]) { F.setWord(o, F.extraAt(x.i), Math.min(EXTRA[x.i].max, x.value)); return o; }
    if (x.kind === 'soft' && x.n < F.SOFT) { o[26 + x.n] = x.value; return o; } if (x.kind === 'patch' && x.n < PATCHES) return F.patchInto(o, x); if (x.kind === 'adjust') { o[25] = x.value; return o; } return null;
  }
  const CHARS = { chars: /[\x20-\x7e]/ }, nameHelp = 'Letters, digits, spaces and signs. The unit gets it with the whole program or when you store';
  const FIRSTS = [...range(R + 1).map((b) => (b === R ? [R, 'Registers'] : [b, `Factory bank P${b}`])), ...range(CARDS).map((c) => [R + 1 + c, `Card bank ${c}`])];
  const load = async (api, b, n) => { const raw = U8(msg(F.loadMessage, api.ctx, b, n)); await api.g.client.send(raw, { gapAfter: 1500 }); };
  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: F.PROGRAM, cols: 5, init: () => F.startProgram(0), fetch: async (api) => { const d = U8(await askProgram(api)); if (!m.algs.includes(d[2])) throw new Error(`The unit plays algorithm ${d[2]}, from a card. The editor does not know it.`); return d; },
    request: (ctx) => msg(F.request, ctx, T.program, NONE, NONE), match: (raw) => { const x = read(raw); return isProgram(x) && x.bank === NONE; }, decode: (raw) => U8(read(raw).data), receive,
    params, sections: [{ key: 'effect', label: 'Effect' }, { key: 'reverb', label: 'Reverb' }, { key: 'mods', label: 'Modulators' }, { key: 'patches', label: 'Patches' }, { key: 'soft', label: 'Soft row' }],
    groupInfo: { 'Patch 0': { note: 'A patch lets a controller, the tempo or an internal source move a setting along up to 8 points.' }, 'Soft row': { note: 'The ten settings that the panel shows first. The number is the place in the edit matrix (row.column).' } },
    note: 'Each change is heard at once. Store the program in a register to keep it.',
    nameField: [{ length: F.NAME, get: F.nameOf, set: (d, t) => { F.setName(d, t); return d; }, ...CHARS, help: nameHelp }, { length: F.KNOB, label: 'ADJUST knob', get: F.knobOf, set: (d, t) => { F.setKnob(d, t); return d; }, ...CHARS, help: 'What the display calls the ADJUST knob. The unit gets it with the whole program' }],
    name: F.nameOf, category: () => 'none', patchKinds: ['effect'],
    sendAll: { label: 'Send', title: 'Send the whole program to the unit. Nothing is stored', memory: false, build: (d, ctx) => programNow(d, ctx) },
    generator: fxGenerator({ params, alg: 'algorithm', label: 'Program', send: 'all', exclude: (p) => p.section === 'soft' }), actions: [putBack],
    galleries: [{ key: 'algorithms', page: 'Algorithms', after: 'effect', icon: '▦', param: 'algorithm', note: 'What each algorithm is made of. Choose one to start with it.', label: (v) => `${ALGO[v].name}: ${WHAT[v]}`, draw: ({ value: v }) => blockChain(CHAIN[v]) }],
    slots: {
      label: 'Programs', banks: FIRSTS, count: (b) => m.factory[b]?.length ?? 50, slotLabel: (_b, i) => String(i), names: (b) => (b < R ? m.factory[b].map(([t]) => t) : null), writable: (b) => b >= R, name: F.nameOf,
      note: (b) => (b < R ? 'Edit loads the program in the unit and reads it.' : b === R ? 'Edit loads the register in the unit and reads it. Store writes the program here.' : 'Only with a memory card in the unit.'),
      fetch: async (api, b, i) => { let d; try { d = U8(await askProgram(api, b, i)); } catch (err) { throw err?.empty ? new Error(b > R ? `${place(b, i)}: no card, or an empty place.` : `${place(b, i)} is empty.`) : err; } if (!m.algs.includes(d[2])) throw new Error(`${place(b, i)} has an algorithm from a card.`); await load(api, b, i); return d; },
      scanBank: async (api, b, onName) => { if (b < R) { m.factory[b].forEach(([t], i) => onName(i, t)); return; } for (const i of range(50)) { try { onName(i, (await ask(api, msg(F.request, api.ctx, T.names, b, i), (x) => x.kind === 'names' && x.bank === b && x.n === i)).name || '(no name)'); } catch (err) { if (!err?.empty) throw err; onName(i, '(empty)'); if (b > R && !i) throw new Error('There is no such bank: put a memory card into the unit.'); } } },
      store: (b, i, ctx, d) => [msg(F.programMessage, ctx, d, b, i)], storeQuestion: (b, i, _ctx, d) => `Store "${F.nameOf(d)}" in ${place(b, i).replace('Register', 'register')}? It replaces what is there. Put back writes that again.`,
      stored: async (api, b, i, d) => sameProgram(await askProgram(api, b, i).catch(() => null), d),
    },
    toSyx: (d, ctx) => msg(F.programMessage, ctx, d), fromSyx: (msgs) => { for (const raw of msgs) { const x = read(raw); if (isProgram(x)) return U8(x.data); } return null; }, toCommon, fromCommon,
  };

  // ---------------------------------------------------------------- program maps and chains
  const pair = (d, o) => d[o] << 7 | d[o + 1], putPair = (d, o, v) => { d[o] = v >> 7; d[o + 1] = v & 127; }, EMPTYSTEP = NONE, STEP = [[EMPTYSTEP, 'Nothing'], ...PROGRAMS];
  const maps = {
    key: 'maps', navGroup: 'unit', mainlib: false, page: 'Program maps', icon: '☰', label: 'Program maps', size: 256 * MAPS, cols: 4, init: () => { const d = new Uint8Array(256 * MAPS); range(128 * MAPS).forEach((i) => putPair(d, 2 * i, PROGRAMS[(i & 127) % PROGRAMS.length][0])); return d; },
    fetch: async (api) => { const d = new Uint8Array(256 * MAPS); for (const n of range(MAPS)) d.set(await askMap(api, n), 256 * n); return d; },
    receive: (raw, d) => { const x = read(raw); if (!d || !x?.ok || !['map', 'mapEntry'].includes(x.kind) || x.n >= MAPS) return null; const o = U8(d); o.set(x.data, 256 * x.n + (x.kind === 'map' ? 0 : 2 * x.at)); return o; },
    sections: range(MAPS).map((n) => ({ key: `m${n}`, label: `Map ${n}` })),
    params: range(MAPS).flatMap((n) => range(128).map((i) => { const o = 256 * n + 2 * i; return { key: `m${n}p${i}`, section: `m${n}`, group: `Program changes ${16 * (i >> 4) + 1} to ${16 * (i >> 4) + 16}`, label: `Program ${i + 1}`, offset: o, size: 2, options: PROGRAMS, control: 'list', get: (d) => pair(d, o), set: (d, v) => putPair(d, o, v), dynamic: (d) => (KNOWN.has(pair(d, o)) ? {} : { options: withPresent(PROGRAMS, pair(d, o)) }), send: (_v, ctx, d) => [msg(F.mapEntry, ctx, n, i, d[o], d[o + 1])] }; })),
    note: 'What each program change loads. The unit uses a map when "Program change" is "Map" (Settings).', actions: [putBack],
    sendAll: { label: 'Send', title: 'Write both program maps to the unit', memory: true, build: (d, ctx) => range(MAPS).map((n) => msg(F.mapMessage, ctx, n, d.slice(256 * n, 256 * n + 256))) },
    toSyx: (d, ctx) => U8(maps.sendAll.build(d, ctx).flat()), fromSyx: (msgs) => { let o = null; for (const raw of msgs) { const x = read(raw); if (x?.kind === 'map' && x.ok && x.n < MAPS) { o ??= maps.init(); o.set(x.data, 256 * x.n); } } return o; },
  };
  // The PCM 80 makes P0.0 of every empty step when it gets all chains in one message: they go one by one.
  const chainMessages = (d, ctx) => range(CHAINS).map((n) => msg(F.chainMessage, ctx, n, d.slice(20 * n, 20 * n + 20)));
  const chains = {
    key: 'chains', navGroup: 'unit', mainlib: false, page: 'Chains', icon: '≣', label: 'Chains', size: 2 * CHAINS * STEPS, cols: 5, init: () => new Uint8Array(2 * CHAINS * STEPS).map((_, i) => (i & 1 ? NONE : 0)), fetch: async (api) => U8(await askChains(api)),
    receive: (raw, d) => { const x = read(raw); if (!x?.ok) return null; if (x.kind === 'chains') return U8(x.data); if (!d || !['chain', 'chainStep'].includes(x.kind) || x.n >= CHAINS) return null; const o = U8(d); o.set(x.data, 20 * x.n + (x.kind === 'chain' ? 0 : 2 * x.at)); return o; },
    params: range(CHAINS).flatMap((n) => range(STEPS).map((s) => { const o = 20 * n + 2 * s; return { key: `c${n}s${s}`, group: `Chain ${n}`, label: `Step ${s + 1}`, offset: o, size: 2, options: STEP, control: 'list', get: (d) => pair(d, o), set: (d, v) => putPair(d, o, v), dynamic: (d) => (KNOWN.has(pair(d, o)) || pair(d, o) === EMPTYSTEP ? {} : { options: withPresent(STEP, pair(d, o)) }), send: (_v, ctx, d) => [msg(F.chainStep, ctx, n, s, d[o], d[o + 1])] }; })),
    note: 'A chain is a row of programs that you step through with a pedal or a program change.', actions: [putBack],
    sendAll: { label: 'Send', title: 'Write all chains to the unit', memory: true, build: chainMessages },
    toSyx: (d, ctx) => U8(chainMessages(d, ctx).flat()), fromSyx: (msgs) => { let o = null; for (const raw of msgs) { const x = read(raw); if (x?.ok && x.kind === 'chains') o = U8(x.data); else if (x?.ok && x.kind === 'chain' && x.n < CHAINS) { o ??= chains.init(); o.set(x.data, 20 * x.n); } } return o; },
  };

  // ---------------------------------------------------------------- settings and setups
  const TX = (i, strip = /^$/) => F.texts(m.settings[i][3]).map((t, v) => [v, t.replace(strip, '')]), percent = { min: 0, max: 100, input: 'number', format: (v) => `${v}%` }, onOff = list('Off', 'On'), ctl = (i) => TX(i, /^(Send|Pgm[+-]) /).map(([v, t]) => [v, t === 'None' ? 'Nothing' : t.replace(/^Ctl (\d+)$/, 'Controller $1')]), whose = list('Program', 'Global');
  const plain = (max, text = String, more = {}) => ({ min: 0, max, input: 'number', format: text, ...more });
  const SET = { // number: [group, label, options or range, help, read only]
    0: ['Audio', 'Word clock', model === '80' ? list('External', 'Internal 48 kHz', 'Internal 44.1 kHz') : list('Analog, 44.1 kHz', 'Analog, 48 kHz', 'Digital, XLR', 'Digital, coaxial')], 1: ['Audio', 'Analog input level', percent], 2: ['Audio', 'Digital input level', percent], 39: ['Audio', 'Output level', list('-10 dBu', '+4 dBu')],
    35: ['Audio', model === '80' ? 'Lock to the digital input' : 'Word size', model === '80' ? onOff : list('16 bit', '18 bit', '20 bit', '24 bit')], 36: ['Audio', 'Copy protection (SCMS)', list('No copy', 'One copy', 'Copies are allowed')], 37: ['Audio', 'Emphasis bit', list('No', 'Yes', 'As the input')],
    3: ['MIDI', 'Receive channel', TX(3)], 4: ['MIDI', 'Transmit channel', TX(4)], 20: ['MIDI', 'Program change', list('On', 'Off', 'Map', 'Chain')], 21: ['MIDI', 'Map', range(34).map((v) => [v, v < 2 ? `Map ${v}` : `Card map ${v - 2}`]), 'Used with Program change Map'], 22: ['MIDI', 'Chain', range(21).map((v) => [v, v ? (v < 11 ? `Chain ${v - 1}` : `Card chain ${v - 11}`) : 'By program change']), 'Used with Program change Chain'], 23: ['MIDI', 'Next program', ctl(23), 'The controller that steps forward'], 24: ['MIDI', 'Previous program', ctl(24), 'The controller that steps back'],
    27: ['MIDI', 'Send MIDI clock', onOff], 28: ['MIDI', 'Dump speed', list('Slow', 'Medium', 'Fast')], 29: ['MIDI', 'Automation', onOff, 'On: the unit sends each change on its panel, and the editor follows it'], 30: ['MIDI', 'Target device ID', plain(127, (v) => (v === 127 ? 'All' : String(v))), 'The device ID in the messages that the unit sends by itself'], 40: ['MIDI', 'Sample dump', TX(40), 'For algorithms from a card'],
    10: ['MIDI', 'Device ID', plain(126), 'Change it on the unit', true], 11: ['MIDI', 'Receive SysEx', onOff, 'Change it on the unit', true],
    12: ['System', 'Memory protection', onOff, 'On: Store on the panel is refused. The editor can still store'], 13: ['System', 'Edit mode', list('Go', 'Pro'), 'Go: the panel shows only the soft row'], 14: ['System', 'Mix mode', whose], 26: ['System', 'Global mix', { ...percent, format: (v) => `${v}% wet` }, 'Used with Mix mode Global'], 15: ['System', 'Tempo mode', whose], 16: ['System', 'Load by itself', onOff, 'On: a program loads as you turn the knob'], 19: ['System', 'Patch update', list('At once', 'Delayed'), 'What patches do after a program is loaded'], 25: ['System', 'While a program loads', list('Bypass', 'Mute')],
    17: ['Bypass', 'Bypass does', list('Mute all', 'Mute the input', 'Mute the output', 'Bypass')], 41: ['Bypass', 'Bypass source', TX(41).map(([v, t]) => [v, t.replace(/^Ctl (\d+)$/, 'Controller $1')])],
    31: ['Tempo', 'Tempo light', onOff], 32: ['Tempo', 'Global tempo', plain(360, (v) => `${v + 40} BPM`), 'Used with Tempo mode Global'], 38: ['Tempo', 'Clock', list('Internal', 'MIDI')], 5: ['Tempo', 'Tap source', SOURCES], 6: ['Tempo', 'Tap threshold', plain(127)],
    7: ['Controllers', 'Foot pedal sends', ctl(7)], 8: ['Controllers', 'Foot switch 1 sends', ctl(8)], 18: ['Controllers', 'Foot switch 2 sends', ctl(18)], 9: ['Controllers', 'ADJUST knob sends', ctl(9)],
  };
  const FIXED = [10, 11, 33, 34], ORDER = [0, 1, 2, 39, 35, 36, 37, 3, 4, 20, 21, 22, 23, 24, 27, 28, 29, 30, 40, 10, 11, 12, 13, 14, 26, 15, 16, 19, 25, 17, 41, 31, 32, 38, 5, 6, 7, 8, 18, 9], SFLT = { 0: 1, 1: 100, 2: 100, 3: 1, 4: 1, 5: 255, 6: 64, 11: 1, 12: 1, 13: 1, 14: 1, 15: 1, 16: 1, 17: 3, 21: 0, 23: 120, 24: 120, 26: 100, 28: 1, 30: 127, 31: 1, 32: 80, 35: 1, 36: 2, 39: 1, 40: 8, 41: 120 }, sAt = (i) => 9 + 2 * i;
  const settings = {
    key: 'settings', mainlib: false, page: 'Settings', icon: '⚙', label: 'Setup', size: F.SETUP, cols: 5, init: () => { const d = new Uint8Array(F.SETUP); [...F.clean('SETUP', 9)].forEach((c, i) => { d[i] = c.charCodeAt(0); }); for (const [i, v] of Object.entries(SFLT)) F.setWord(d, sAt(Number(i)), Math.min(v, m.settings[i][2])); return d; }, fetch: async (api) => U8(await askSetup(api)),
    receive: (raw, d) => { const x = read(raw); if (!x?.ok) return null; if (x.kind === 'setup' && x.n === NONE) return U8(x.data); if (!d || x.kind !== 'value' || x.cls || !SET[x.i]) return null; const o = U8(d); F.setWord(o, sAt(x.i), x.value); return o; },
    params: ORDER.map((i) => { const [group, label, kind, help = '', readOnly] = SET[i], opts = Array.isArray(kind); return { key: `s${i}`, group, label, help, offset: sAt(i), size: 2, get: (d) => F.word(d, sAt(i)), set: (d, v) => F.setWord(d, sAt(i), v), ...(opts ? { options: kind, ...(kind.length > 18 ? { control: 'list', dynamic: (d) => { const v = F.word(d, sAt(i)); return kind.some(([x]) => x === v) ? {} : { options: [...kind, [v, `Value ${v}`]] }; } } : {}) } : kind), ...(readOnly ? { readOnly } : {}), n: i }; }),
    sendParam: (p, v, _d, ctx) => (p.readOnly ? null : msg(F.valueMessage, ctx, 0, p.n, v)), note: 'The unit keeps each change at once. A setup holds all of them under a name.',
    nameField: { length: 9, get: (d) => String.fromCharCode(...d.slice(0, 9)).replace(/[^\x20-\x7e]/g, ' ').trim(), set: (d, t) => { [...F.clean(t, 9)].forEach((c, i) => { d[i] = c.charCodeAt(0); }); return d; }, ...CHARS, help: 'The name of the setup. The unit gets it when you store the setup' }, name: (d) => settings.nameField.get(d), actions: [putBack],
    sendAll: { label: 'Send', title: 'Write the settings of the unit. The device ID stays', memory: true, build: (d, ctx) => ORDER.filter((i) => !FIXED.includes(i)).map((i) => msg(F.valueMessage, ctx, 0, i, F.word(d, sAt(i)))) },
    slots: {
      label: 'Setups', banks: [[0, 'Setups']], count: () => SETUPS, slotLabel: (_b, i) => String(i), writable: () => true, name: (d) => settings.nameField.get(d), note: () => 'Edit reads the setup and uses it. Store writes the settings here.',
      fetch: async (api, _b, i) => { const d = U8(await askSetup(api, i)); api.send(settings.sendAll.build(d, api.ctx)); return d; }, scanBank: async (api, _b, onName) => { for (const i of range(SETUPS)) onName(i, settings.name(await askSetup(api, i)) || '(no name)'); },
      store: (_b, i, ctx, d) => [msg(F.setupMessage, ctx, ownIds(d, ctx), i)], storeQuestion: (_b, i, _ctx, d) => `Store the settings as "${settings.name(d)}" in setup ${i}? They replace what is there. Put back writes that again.`, stored: async (api, _b, i, d) => { const x = await askSetup(api, i).catch(() => null); return !!x && same(settled(x), settled(d)); },
    },
    toSyx: (d, ctx) => U8(msg(F.setupMessage, ctx, d)), fromSyx: (msgs) => { let o = null; for (const raw of msgs) { const x = read(raw); if (x?.ok && x.kind === 'setup') o ??= U8(x.data); } return o; },
  };
  /** A setup must not take the unit off this device ID or switch SysEx off. */
  const ownIds = (d, ctx) => { const o = U8(d); F.setWord(o, sAt(10), Math.min(126, devOf(ctx))); F.setWord(o, sAt(11), 1); return o; };

  // ---------------------------------------------------------------- files, dumps
  const neverSend = (raw) => F.harmful(raw);
  const skipOnSend = (raw) => { const x = parse(raw); if (!x) return F.harmful(raw) ? 'sample dump message(s)' : null; if (x.product !== m.product) return `message(s) for the PCM ${m.key === '80' ? '81' : '80'}`; if (x.kind === 'request' || x.kind === 'config' || x.kind === 'names' || x.kind === 'nak') return 'request(s) and answer(s)'; if (x.kind === 'program' && x.bank !== NONE && x.bank < R) return 'factory program(s)'; if (x.kind === 'program' && x.ok && !m.algs.includes(x.data[2])) return 'program(s) with an algorithm from a card'; return F.harmful(raw) ? `message(s) that the ${NAME} must not get` : null; };
  function rewriteOnSend(raw, ctx) {
    const x = read(raw); if (!x) return null; if (x.kind === 'setup' && x.ok) return [U8(msg(F.setupMessage, ctx, ownIds(x.data, ctx), x.n))]; if (x.kind === 'value' && x.ok && !x.cls && FIXED.includes(x.i)) return [];
    if (x.kind === 'chains' && x.ok) return chainMessages(x.data, ctx).map(U8);
    if (x.dev === devOf(ctx)) return null; const o = U8(raw); o[3] = devOf(ctx); return [o];
  }
  function sendQuestion(msgs) {
    const l = msgs.map((raw) => parse(raw, m)).filter((x) => x && (x.ok || x.kind === 'old')), n = (f) => l.filter(f).length, s = (k, t) => (k ? `${k} ${t}${k > 1 ? 's' : ''}` : '');
    const what = [s(n((x) => ['program', 'old'].includes(x.kind) && x.bank !== NONE), 'program'), s(n((x) => x.kind === 'setup' && x.n !== NONE), 'setup'), s(n((x) => x.kind === 'map'), 'program map'), n((x) => x.kind === 'chains' || x.kind === 'chain') ? 'the chains' : '', n((x) => (x.kind === 'value' && !x.cls) || (x.kind === 'setup' && x.n === NONE)) ? 'the settings of the unit' : ''].filter(Boolean);
    return what.length ? { title: 'Replace memory', text: `Replace ${what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what.at(-1)}` : what[0]} on the ${NAME}?${storesOf(msgs).length ? ' The editor reads the old ones first: Put back writes them again.' : ''}`, ok: 'Replace' } : null;
  }
  const titleOf = (d) => `"${F.nameOf(d)}" (${ALGO[d[2]]?.name ?? `algorithm ${d[2]}`})`;
  function describe(raw) {
    const x = parse(raw); if (!x) return null; const N = `PCM ${x.product === 7 ? 80 : 81}`, own = x.product === m.product, where = (b, n) => (own ? place(b, n) : `bank ${b}, program ${n}`); if (x.kind === 'old') return `${N} program of software 1.00`; if (!x.ok) return `${N} message (damaged)`;
    switch (x.kind) {
      case 'program': return `${N} ${x.bank === NONE ? 'program' : where(x.bank, x.n)} ${titleOf(x.data)}`; case 'setup': return `${N} setup${x.n === NONE ? '' : ` ${x.n}`} "${settings.name(x.data)}"`; case 'map': return `${N} program map ${x.n}`; case 'chains': return `${N} chains`; case 'chain': return `${N} chain ${x.n}`;
      case 'value': return `${N} ${['setting', 'parameter', 'program setting'][x.cls] ?? 'value'} ${x.i} = ${x.beat ? `${F.echoesOf(x.value)} in ${F.beatsOf(x.value)} beats` : x.value}`; case 'load': return `${N} loads ${where(x.bank, x.n)}`; case 'names': return `${N} name of ${where(x.bank, x.n)}: ${x.name}`; case 'patch': return `${N} patch ${x.n}`; case 'soft': return `${N} soft row ${x.n}`; case 'config': return `${N} software ${x.version}`; case 'nak': return `${N}: not available`; case 'request': return `${N} request ${x.ask}`; default: return `${N} message ${x.type}`;
    }
  }
  function libraryItems(msgs) {
    const items = [], groups = new Map(), group = (key, label, object, raw) => { const g = groups.get(key) ?? { key, label, name: '', object, msgs: [] }; if (!groups.has(key)) { groups.set(key, g); items.push(g); } g.msgs.push(U8(raw)); };
    for (const raw of msgs) {
      const x = read(raw); if (x && ['request', 'config', 'names', 'nak'].includes(x.kind)) continue;
      if (isProgram(x)) items.push({ key: `p${x.bank}.${x.n}`, label: x.bank === NONE ? 'Program' : place(x.bank, x.n), name: F.nameOf(x.data), object: 'program', data: U8(x.data), msgs: [U8(raw)] });
      else if (x?.ok && x.kind === 'setup') items.push({ key: `s${x.n}`, label: x.n === NONE ? 'Settings' : `Setup ${x.n}`, name: settings.name(x.data), object: 'settings', data: U8(x.data), msgs: [U8(raw)] });
      else if (x?.ok && x.kind === 'map' && x.n < MAPS) group('maps', 'Program maps', 'maps', raw); else if (x?.ok && (x.kind === 'chains' || (x.kind === 'chain' && x.n < CHAINS))) group('chains', 'Chains', 'chains', raw); else items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
    }
    for (const g of groups.values()) g.data = { maps, chains }[g.object].fromSyx(g.msgs); return items;
  }
  const dumpSpec = (g) => ({
    text: 'The registers, the program that plays, the setups, the settings, both program maps and the chains. With a memory card, its programs too.', name: 'All registers', what: 'the registers and settings', notes: 'Registers, what played, setups, settings, program maps, chains.', empty: 'The unit sent nothing.',
    plan: async () => {
      const api = { g, ctx: g.ctx }, banks = await askBanks(api), cards = range(CARDS).map((c) => R + 1 + c).filter((b) => banks[b]);
      const some = (b, k) => ({ label: `${b === R ? 'Registers' : `Card bank ${b - R - 1}, programs`} ${10 * k} to ${10 * k + 9}`, read: async () => { const out = []; for (const i of range(10).map((x) => 10 * k + x)) { try { const d = await askProgram(api, b, i); g.setSlotName?.('program', b, i, F.nameOf(d)); out.push(...msg(F.programMessage, g.ctx, d, b, i)); } catch (err) { if (!err?.empty) throw err; g.setSlotName?.('program', b, i, '(empty)'); } } return out.length ? out : null; } });
      return [...[R, ...cards].flatMap((b) => range(5).map((k) => some(b, k))), { label: 'Program that plays', read: async () => msg(F.programMessage, g.ctx, await askProgram(api)) }, { label: 'Settings', read: async () => msg(F.setupMessage, g.ctx, await askSetup(api)) }, { label: 'Setups', read: async () => { const o = []; for (const n of range(SETUPS)) o.push(...msg(F.setupMessage, g.ctx, await askSetup(api, n), n)); return o; } },
        { label: 'Program maps', read: async () => maps.toSyx(await maps.fetch(api), g.ctx) }, { label: 'Chains', read: async () => chains.toSyx(await chains.fetch(api), g.ctx) }];
    },
  });

  // ---------------------------------------------------------------- Head Library translator
  const FAMILY = 'lexicon-pcm80', TYPE = { 0: 'Plate', 1: 'Chamber', 2: 'Hall', 3: 'Reverse', 4: 'Hall', 5: 'Chamber', 6: 'Hall', 7: 'Plate', 8: 'Plate', 9: 'Plate', 35: 'Chamber', 36: 'Plate', 37: 'Reverse', 40: 'Chamber', 49: 'Hall', 50: 'Chamber', 56: 'Chamber' };
  const of = (a, label, group) => a.used.find((p) => p.label === label && (!group || p.group === group)), val = (d, p) => (p ? F.valueOf(d, p.i) : undefined);
  function toCommon(d) {
    const a = ALGO[d[2]], effects = {}, v = (l, g) => val(d, of(a, l, g)), part = (l, g) => { const p = of(a, l, g); return p ? val(d, p) / p.max : undefined; }, own = (p) => p && !F.isBeat(d, p.i);
    const fx = part('Effect and reverb') ?? 0.5, link = v('Link') ?? 0, pre = of(a, 'Pre-delay'), r = effects.reverb = { type: TYPE[a.id], level: fx > 0 ? 1 : 0, size: part('Size') ?? part('Duration') };
    r.seconds = v('Mid decay') !== undefined ? F.decayMs(v('Mid decay'), v('Size') ?? 0, F.HALF_TIME.has(a.id), link) / 1000 : (140 + 5 * (v('Duration') ?? 0)) / 1000; r.time = clamp(r.seconds / 20, 0, 1); if (own(pre)) { r.preDelayMs = 2 * val(d, pre); r.preDelay = clamp(r.preDelayMs / 250, 0, 1); }
    const voice = of(a, 'Voice 1', 'Delay time'), level = (of(a, 'Voice 1', 'Levels') ?? of(a, 'Voice 1 level')), back = of(a, 'Voice 1', 'Feedback') ?? of(a, 'Voice 1 feedback');
    if (voice && fx < 1) { const beat = F.isBeat(d, voice.i), w = val(d, voice), ms = beat ? 60000 / (F.word(d, 36) + 40) * F.beatsOf(w) / Math.max(1, F.echoesOf(w)) : w; if (level && val(d, level) !== 80 && a.id !== 7) effects.delay = { type: a.name, level: 1, ms: Math.round(ms), time: clamp(ms / 2000, 0, 1), feedback: back ? Math.abs(val(d, back) - 100) / 100 : 0 }; }
    if (a.id === 7) { effects.chorus = { type: 'CHORUS', level: 1 - fx, depth: clamp(v('Voice 1 depth') / 30, 0, 1), rate: clamp(v('Voice 1 rate') / 100, 0, 1) }; effects.modulation = { ...effects.chorus }; } if (a.id === 6) { effects.flanger = { type: 'FLANGER', level: 1, depth: 0.5 }; effects.modulation = { ...effects.flanger }; }
    const shift = of(a, 'Voice 1', 'Pitch') ?? of(a, 'Shift, both sides'); if (shift?.max === 7200) effects.harmonizer = { type: 'PITCH SHIFT', level: 1, semitones: Math.round(val(d, shift) - 3600) / 100 }; if (a.id === 56) effects.harmonizer = { type: 'PITCH SHIFT', level: 1, semitones: v('Semitones') - 12 };
    return { model: 1, kind: 'effect', name: F.nameOf(d), effects, extra: { family: FAMILY, model: NAME, algorithm: a.name, data: Array.from(d), match: hashBytes(d) } };
  }
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra, fx = c?.effects ?? {}, on = (k) => !!fx[k] && (fx[k].level ?? 1) > 0;
    if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === F.PROGRAM && m.algs.includes(x.data[2])) { r.mapped.push('Program (exact)'); return { data: U8(x.data), report: tidy(r) }; }
    const kind = String(fx.reverb?.type ?? '').toLowerCase(), shifts = on('harmonizer') && m.key === '81', mod = ['chorus', 'flanger', 'modulation', 'phaser'].find(on);
    const alg = shifts ? 40 : mod ? (mod === 'flanger' ? 6 : 7) : on('reverb') ? (/plate|spring/.test(kind) ? 0 : /revers|gate|inverse/.test(kind) ? 3 : /room|chamber|ambi/.test(kind) ? 1 : 4) : 0;
    const a = ALGO[alg], d = F.startProgram(alg, String(c?.name ?? 'Init').normalize('NFKD').replace(/[^\x20-\x7e]/g, '')), put = (label, v, what, group) => { const p = of(a, label, group); if (p && Number.isFinite(v)) { F.setValue(d, p.i, clamp(Math.round(v), 0, p.max)); if (what) r.approximated.push(what); } }, used = [];
    if (on('reverb')) {
      const e = fx.reverb, s = e.seconds ?? (Number.isFinite(e.time) ? e.time * 20 : NaN), pre = e.preDelayMs ?? (Number.isFinite(e.preDelay) ? e.preDelay * 250 : NaN); if (Number.isFinite(e.size)) put(a.size ? 'Size' : 'Duration', clamp(e.size, 0, 1) * (a.size?.max ?? 112), 'Room size'); if (Number.isFinite(pre)) put('Pre-delay', pre / 2, 'Reverb pre-delay');
      if (Number.isFinite(s) && a.by('Mid decay')) { let best = 0, off = Infinity; for (const v of range(64)) { const q = Math.abs(F.decayMs(v, F.valueOf(d, a.size.i), F.HALF_TIME.has(a.id), 1) / 1000 - s); if (q < off) { off = q; best = v; } } put('Mid decay', best, 'Reverb time'); } r.mapped.push(`Reverb as ${a.name}`); used.push('reverb');
    }
    const quiet = () => { for (const p of a.used) if (/^Voice \d( level)?$/.test(p.label) && p.group === 'Levels') F.setValue(d, p.i, 80); };
    if (on('delay') && of(a, 'Voice 1', 'Delay time')) { const ms = fx.delay.ms ?? (Number.isFinite(fx.delay.time) ? fx.delay.time * 2000 : NaN), n = a.used.filter((p) => p.group === 'Delay time' && /^Voice/.test(p.label)); quiet(); for (const k of [1, 2]) { if (Number.isFinite(ms)) put(`Voice ${k}`, Math.min(ms, n[0].max), k === 1 ? 'Delay time' : null, 'Delay time'); put(`Voice ${k}`, 150, null, 'Levels'); put(`Voice ${k}`, 100 + 95 * clamp(fx.delay.feedback ?? 0, 0, 1), k === 1 ? 'Delay feedback' : null, 'Feedback'); put(`Voice ${k} feedback`, 100 + 95 * clamp(fx.delay.feedback ?? 0, 0, 1), null); } r.mapped.push(`Delay as two voices of ${a.name}`); used.push('delay'); } else if (alg < 5) quiet();
    if (mod && !shifts) { if (alg === 7) for (const k of range(6)) { put(`Voice ${k + 1} depth`, 30 * clamp(fx[mod].depth ?? 0.3, 0, 1), k ? null : 'Chorus depth'); put(`Voice ${k + 1} rate`, 100 * clamp(fx[mod].rate ?? 0.3, 0, 1), k ? null : 'Chorus rate'); } r.mapped.push(`Modulation as ${a.name}`); used.push(mod, 'modulation'); }
    if (shifts) { const n = Number(fx.harmonizer.semitones ?? fx.harmonizer.interval ?? 0); put('Shift, both sides', 3600 + 100 * clamp(Number.isFinite(n) ? n : 0, -36, 36), 'Pitch interval'); r.mapped.push('Pitch shift'); used.push('harmonizer'); }
    const mix = of(a, 'Effect and reverb'); if (mix) F.setValue(d, mix.i, on('reverb') ? (on('delay') || mod ? 50 : 100) : 0);
    for (const k of Object.keys(fx)) if (!used.includes(k)) r.dropped.push(`Effect ${k}`); if (!used.length) r.dropped.push(`No effect in the source that the ${NAME} has`);
    return { data: d, report: tidy({ ...r, approximated: [...new Set(r.approximated)] }) };
  }

  // ---------------------------------------------------------------- simulator
  function simulate() {
    const st = { dev: 0, now: F.startProgram(0, 'DEMO PLATE'), regs: range(50).map((i) => (i < 20 ? F.startProgram(m.algs[i % m.algs.length], `DEMO ${i}`) : null)), setup: settings.init(), setups: range(SETUPS).map(() => settings.init()), maps: range(MAPS).map((n) => maps.init().slice(256 * n, 256 * n + 256)), chains: chains.init() };
    const at = (b, n) => (b === NONE ? st.now : b < R ? (m.factory[b][n] && m.algs.includes(m.factory[b][n][1]) ? F.startProgram(m.factory[b][n][1], m.factory[b][n][0]) : null) : b === R ? st.regs[n] : null);
    return { state: st, handle(raw) {
      if (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1 && (raw[2] === 127 || raw[2] === st.dev)) return [U8([0xf0, 0x7e, st.dev, 6, 2, 6, 0, 0, m.product, 0, 1, ...(m.key === '80' ? [0x0a, 0] : [0, 0]), 0, 0, 0xf7])];
      const x = read(raw), ctx = { deviceId: st.dev }, out = (b) => [U8(b)], nak = () => out(F.message(m, st.dev, T.nak)); if (!x || (x.dev !== st.dev && x.dev !== 127) || !x.ok) return [];
      if (x.kind === 'request') {
        const { ask: q, a, b } = x;
        if (q === T.program) { const d = at(a, b); return d ? out(msg(F.programMessage, ctx, d, a, b)) : nak(); } if (q === T.names) { const d = at(a, b); return d ? out(F.message(m, st.dev, T.names, a, b, ...[F.clean(ALGO[d[2]].name, 12), F.clean(F.nameOf(d), 12), F.clean(F.knobOf(d), 9)].flatMap((t) => [...t].map((c) => c.charCodeAt(0))))) : nak(); }
        if (q === T.config) return out(F.message(m, st.dev, 0, m.key === '80' ? [1, 10] : [1, 0], [...'00:00:00Jan 01 1996'].map((c) => c.charCodeAt(0)), [0, 4, 0, 0, 0, 0, 0, 0], range(57).flatMap((i) => [i <= R ? 50 : 0, i < R ? 1 : 0]), range(85).map(() => 0)).slice(0, 232).concat(0xf7));
        if (q === T.setup && (a === NONE || a < SETUPS)) return out(msg(F.setupMessage, ctx, a === NONE ? st.setup : st.setups[a], a)); if (q === T.map && a < MAPS) return out(msg(F.mapMessage, ctx, a, st.maps[a])); if (q === T.chain && a < CHAINS) return out(msg(F.chainMessage, ctx, a, st.chains.slice(20 * a, 20 * a + 20))); if (q === T.chains && !a) return out(msg(F.chainsMessage, ctx, st.chains));
        if (q === T.value) { const p = ALGO[st.now[2]].params[b]; if (a === 0 && m.settings[b]) return out(msg(F.valueMessage, ctx, 0, b, F.word(st.setup, sAt(b)))); if (a === 1 && p) return out(msg(F.valueMessage, ctx, 1, b, F.valueOf(st.now, b), F.isBeat(st.now, b))); if (a === 2 && EXTRA[b]) return out(msg(F.valueMessage, ctx, 2, b, F.word(st.now, F.extraAt(b)))); }
        if (q === T.patch && a < PATCHES) return out(msg(F.patchMessage, ctx, st.now, a)); if (q === T.soft && a < F.SOFT) return out(msg(F.softMessage, ctx, a, st.now[26 + a])); return nak();
      }
      if (x.kind === 'program' && x.data && m.algs.includes(x.data[2])) { if (x.bank === NONE) st.now = U8(x.data); else if (x.bank === R && x.n < 50) st.regs[x.n] = U8(x.data); } if (x.kind === 'load') { const d = at(x.bank, x.n); if (d) st.now = U8(d); }
      if (x.kind === 'value' && !x.cls && m.settings[x.i] && x.value <= m.settings[x.i][2]) { F.setWord(st.setup, sAt(x.i), x.value); if (x.i === 10) st.dev = x.value; } else if (x.kind === 'value' && x.cls || (x.kind === 'soft' && (x.value === NONE || (x.value & 15) < 7)) || x.kind === 'patch' || x.kind === 'adjust') st.now = receive(raw, st.now) ?? st.now;
      if (x.kind === 'setup') { if (x.n === NONE) st.setup = U8(x.data); else if (x.n < SETUPS) st.setups[x.n] = U8(x.data); } if (x.kind === 'map' && x.n < MAPS) st.maps[x.n] = U8(x.data); if (x.kind === 'mapEntry' && x.n < MAPS) st.maps[x.n].set(x.data, 2 * x.at); if (x.kind === 'chains') st.chains = U8(x.data); if (x.kind === 'chain' && x.n < CHAINS) st.chains.set(x.data, 20 * x.n); if (x.kind === 'chainStep' && x.n < CHAINS) st.chains.set(x.data, 20 * x.n + 2 * x.at);
      return [];
    } };
  }

  const def = {
    coverage, unitSetup, midiNotes, sysex: { manufacturer: [0x06], model: m.product, deviceIdDefault: 0 }, keyboard: false, minGap: 10, gapAfter,
    identity: (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 6 && raw[6] === 0 && raw[7] === 0 && raw[8] === m.product,
    requests: [{ label: 'Program', bytes: (ctx) => msg(F.request, ctx, T.program, NONE, NONE), timeout: 3000 }, { label: 'Settings', bytes: (ctx) => msg(F.request, ctx, T.setup, NONE), timeout: 2500 }, ...range(MAPS).map((n) => ({ label: `Program map ${n}`, bytes: (ctx) => msg(F.request, ctx, T.map, n), timeout: 2500 })), { label: 'Chains', bytes: (ctx) => msg(F.request, ctx, T.chains, 0), timeout: 2500 }, ...range(50).map((i) => ({ label: `Register ${i}`, bytes: (ctx) => msg(F.request, ctx, T.program, R, i), timeout: 2500 }))],
    completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry),
    isOwn: (raw) => !!read(raw), isRequest: (raw) => read(raw)?.kind === 'request', recognise: (raw) => { const x = read(raw); return !!x && x.kind !== 'other'; },
    describe, libraryItems, simulate, neverSend, skipOnSend, rewriteOnSend, sendQuestion, beforeWrite, afterSend, objects: [program, settings, maps, chains],
  };
  return { def, _test: { F, m, R, unit, simulate, describe, libraryItems, gapAfter, beforeWrite, afterSend, putBack, toCommon, fromCommon, dumpSpec, askProgram, askSetup, askValue, askMap, askChains, askBanks, sameProgram, settled, FIXED } };
}
const RATIOS = F.range(24).flatMap((e) => F.range(24).map((b) => [F.ratio(e + 1, b + 1), `${e + 1} in ${b + 1} beat${b ? 's' : ''}`]));
