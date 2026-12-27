// The editor of the Lexicon 300 and 300L (one definition for each: lexicon-m300.js, lexicon-300l.js). Records, texts and messages are in
// lexicon-300-format.js, the algorithms in lexicon-300-data.js. Protocol, what is blocked and what was checked: docs/devices/lexicon-300.md.
import * as F from './lexicon-300-format.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { fxGenerator } from './fx-generator.js';
import { blockChain } from './fx-blocks.js';
import { partsDump } from '../generic/partsdump.js';

const { parse, ALGOS, SETUP, EFFECT, USER, ASK } = F;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), range = (n) => Array.from({ length: n }, (_, i) => i);
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const CONFIGS = ['Single', 'Dual mono', 'Cascade, A into B'], KINDS = ['Effect A', 'Effect B', 'Setup'];
const NOTES = { 'Time and spread': 'Follow the size: a larger room has a longer reverb', 'Predelay left': 'About 40 ms gives the smoothest pitch', Predelay: '', 'Automatic reset': 'Starts the splice again when the sound stops', PONS: 'Use it only when the digital output goes to a 16-bit recorder', 'Shelf level': 'The level above the high cut', Glide: '100 % is no change' };

export function makeDefinition({ model, id, unitSetup, coverage, midiNotes }) {
  const m = F.MODELS[model], L = model === '300L', NAME = L ? '300L' : '300', LIVE = m.live, unit = { undo: [], config: null };
  const effectLabel = (n) => (n >= LIVE ? 'Edited here, not in a register' : n >= m.effects + USER ? 'Nothing' : n >= m.effects ? `User effect ${n - m.effects + 1}` : `${n + 1} ${m.effectNames[n]}`);
  const setupLabel = (n) => (n >= m.setups + USER ? 'Nothing' : n >= m.setups ? `User setup ${n - m.setups + 1}` : `${n + 1} ${m.setupNames[n]}`);
  const effectList = range(m.effects + USER).map((n) => [n, effectLabel(n)]), setupList = range(m.setups + USER).map((n) => [n, setupLabel(n)]);
  const legal = (n, split) => n >= m.effects || (m.algs[n] > 4) === split;
  const value = (tab, n, v, ctx) => F.valueMessage(tab, n, v, chOf(ctx));

  // ---------------------------------------------------------------- reading
  async function ask(api, bytes, ok, timeout = 2500) {
    for (let i = 1; ; i++) {
      try { const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { const x = parse(raw); return !!x?.ok && ok(x); }, timeout }); return parse(r.raw ?? r); } catch (err) { if (err?.cancelled || i >= 2) throw err; }
    }
  }
  const askValue = async (api, tab, n) => (await ask(api, F.askValue(tab, n, chOf(api.ctx)), (x) => x.kind === 'value' && x.form === 1 && x.table === tab && x.n === n)).value;
  const askStored = async (api, what, i) => (await ask(api, F.request(what === 'setup' ? ASK.userSetup : ASK.userEffect, 0, i, chOf(api.ctx)), (x) => x.kind === what && !x.factory && x.reg === i)).data;
  const HIDDEN = 'The 300L sends the programs above 128 with a byte that MIDI does not allow, so no computer can read them.';
  async function askFactory(api, what, i) {
    if (i > 127) throw new Error(`${HIDDEN} ${what === 'setup' ? 'Load this setup on the LARC. Then read the setup and the effects here.' : 'Choose this effect on the Setup page. Then read the effect.'}`);
    return (await ask(api, F.request(what === 'setup' ? ASK.factorySetup : ASK.factoryEffect, 0, i, chOf(api.ctx)), (x) => x.kind === what && x.factory && x.reg === i)).data;
  }
  /** The playing setup or effect. The unit leaves some changed values out of its answer: they come one by one. */
  async function askLive(api, what) {
    const ch = chOf(api.ctx), kind = what === 'setup' ? 'liveSetup' : 'liveEffect';
    if (what === 'B' && !(await config(api))) throw new Error('A single setup has no effect B.');
    const d = Uint8Array.from((await ask(api, F.askLive(what, ch), (x) => x.kind === kind && (what === 'setup' || x.at === what))).data), tab = what === 'setup' ? 2 : what === 'A' ? 5 : 6;
    for (const i of range(what === 'setup' ? 2 : 4)) {
      const p = (what === 'setup' ? 20 : 0) + 5 * i, at = F.patchAt(d, i);
      d[at] = await askValue(api, tab, p); d[at + 1] = await askValue(api, tab, p + 1); F.setScale(d, i, await askValue(api, tab, p + 2)); d[at + 3] = await askValue(api, tab, p + 3);
    }
    if (what === 'setup') { for (const [n] of F.setupValues(d)) levelReceive(d, { n, value: await askValue(api, 2, n) }); if (!F.configOf(d)) d[14] = 0; unit.config = F.configOf(d); }
    return d;
  }
  async function config(api) { unit.config = await askValue(api, 2, 12); return unit.config; }
  const live = (n) => n >= m.effects + USER;

  // ---------------------------------------------------------------- sending
  /** An effect that plays. The 300L only keeps the record: a value then loads it. */
  const effectMessages = (d, at, ctx) => [F.liveMessage(at, d, chOf(ctx)), ...(L ? [value(2, at === 'B' ? 14 : 13, LIVE + (at === 'B' ? 1 : 0), ctx)] : [])];
  /** A setup, then its effects by number, then the levels: a bulk load leaves some of them at 0. */
  function setupMessages(d, ctx) {
    const split = F.configOf(d) > 0, o = Uint8Array.from(d); o[13] = LIVE; if (split) o[14] = LIVE + 1;
    return [F.liveMessage('setup', o, chOf(ctx)), value(2, 13, d[13], ctx), ...(split ? [value(2, 14, d[14], ctx)] : []), ...F.setupValues(d).map(([n, v]) => value(2, n, v, ctx))];
  }
  function gapAfter(b) {
    const x = parse(b); if (!x) return 0;
    if (x.kind === 'liveSetup' || x.kind === 'liveEffect') return L && x.kind === 'liveEffect' ? 100 : 4000; // the signal processors take the program
    if (x.kind === 'value') return x.table === 2 && (x.n === 13 || x.n === 14) ? 2000 : 15;
    return x.kind === 'request' || x.kind === 'info' ? 0 : 120;
  }
  const PROTECTED = `The ${NAME} did not keep it. Set ${L ? 'COPY PROTECT to OFF (CTRL, page 3)' : 'Copy Tools to ENABLE (CONTROL, page 8)'}.`;
  /** The memory protection of the unit stops every bulk load, without a message. */
  async function unprotect(api) { if (await askValue(api, 0, 25)) return; await api.g.client.send(Uint8Array.from(value(0, 25, 1, api.ctx))); api.toast?.(`The memory protection of the ${NAME} was on. It is off now.`, 'info', 6000); }
  const storesOf = (msgs) => msgs.map((raw) => parse(raw)).filter((x) => x?.ok && x.cls === 1 && !x.factory);
  const askEvent = async (api, i) => (await ask(api, F.request(ASK.event, 0, i, chOf(api.ctx)), (x) => x.kind === 'event' && x.index === i));
  const askMap = async (api, i) => (await ask(api, F.request(ASK.map, 0, i, chOf(api.ctx)), (x) => x.kind === 'map' && x.reg === i)).data;
  async function beforeWrite(api, msgs) {
    if (msgs.some((raw) => (parse(raw)?.cls ?? 9) < 2)) await unprotect(api);
    const old = [];
    for (const x of storesOf(msgs)) old.push([x.kind, x.reg, await askStored(api, x.kind, x.reg)]);
    if (old.length) { unit.undo.push(old); unit.undo.splice(0, unit.undo.length - 20); }
    return true;
  }
  const regName = (kind, i) => `User ${kind} ${i + 1}`;
  async function afterSend(api, msgs) {
    const lost = [], unread = [];
    for (const x of storesOf(msgs)) { try { if (!same(await askStored(api, x.kind, x.reg), x.data)) lost.push(regName(x.kind, x.reg)); } catch { unread.push(regName(x.kind, x.reg)); } }
    for (const x of msgs.map((raw) => parse(raw)).filter((y) => y?.ok && y.kind === 'map')) { try { if (!same(await askMap(api, x.reg), x.data)) lost.push(`Program change ${x.reg + 1}`); } catch { unread.push(`Program change ${x.reg + 1}`); } }
    return { lost, unread };
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
    run: async (api) => {
      const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
      const bad = []; await unprotect(api);
      for (const [kind, i, d] of last) { await api.g.client.send(Uint8Array.from(F.storeMessage(d, i, chOf(api.ctx))), { gapAfter: 120 }); if (!same(await askStored(api, kind, i), d)) bad.push(regName(kind, i)); }
      if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. ${PROTECTED}`, 'warn', 10000); return false; }
      unit.undo.pop(); api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
    },
  };
  const findChannel = {
    label: 'Find the channel', title: `Ask the ${NAME} on all 16 SysEx channels and use the one that answers`,
    run: async (api) => {
      for (const ch of range(16)) {
        try {
          const r = await api.g.client.request(Uint8Array.from(F.request(ASK.count, 0, 0, ch)), { match: (_m, raw) => { const x = parse(raw); return x?.kind === 'value' && x.form === 3; }, timeout: 700 }), n = parse(r.raw ?? r).value;
          api.g.channel = ch; api.toast(n === m.words ? `The ${NAME} is on SysEx channel ${ch + 1}.` : `A ${n > 60 ? '300L' : '300'} is on SysEx channel ${ch + 1}. Use the editor for that model.`, n === m.words ? 'good' : 'warn', 8000); return;
        } catch (err) { if (err?.cancelled) throw err; }
      }
      api.toast(`The ${NAME} did not answer. Check both MIDI cables.`, 'warn', 8000);
    },
  };

  // ---------------------------------------------------------------- MIDI patches
  const setupTargets = () => [...F.LEVELS.flat().filter((l, i, a) => a.findIndex((x) => x.n === l.n) === i).sort((a, b) => a.n - b.n).map((l) => [l.n, l.label])];
  const levelTargets = (d) => [...(F.LEVELS[F.configOf(d)] || []).map((l) => [l.n, l.label]), ...(L ? [[18, 'LFO shape'], [19, 'LFO speed']] : [])];
  function patchParams(n, tab, targets, all, last) {
    return range(n).flatMap((i) => {
      const at = (d) => F.patchAt(d, i), p = (n === 2 ? 20 : 0) + 5 * i, base = { section: 'patches', group: `Patch ${i + 1}`, offset: 0 }, off = (d) => !d[at(d)];
      return [
        { ...base, key: `src${i}`, label: 'Source', options: F.SOURCES.map((t, v) => [v, t]), control: 'list', relayout: true, get: (d) => d[at(d)], set: (d, v) => { d[at(d)] = v; }, lex: [tab, p], help: 'What moves the setting' },
        { ...base, key: `dst${i}`, label: 'Setting', options: all, get: (d) => d[at(d) + 1], set: (d, v) => { d[at(d) + 1] = v; }, lex: [tab, p + 1], help: 'The setting that moves', dynamic: (d) => { const l = targets(d), v = d[at(d) + 1]; return { hidden: off(d), options: l.some(([k]) => k === v) ? l : [...l, [v, `Setting ${v} (not in this ${last})`]] }; } },
        { ...base, key: `scl${i}`, label: 'Amount', min: -200, max: 200, input: 'number', unit: '%', get: (d) => clamp(F.percentOf(m, F.scaleOf(d, i)), -200, 200), set: (d, v) => F.setScale(d, i, F.scaleFrom(m, v)), format: (v) => (v > 0 ? `+${v}` : String(v)), send: (_v, ctx, d) => [value(tab, p + 2, F.scaleOf(d, i), ctx)], help: 'How far, and in which direction. 100 % moves over the whole range', dynamic: (d) => ({ hidden: off(d) }) },
        { ...base, key: `thr${i}`, label: 'Threshold', min: 0, max: 127, input: 'number', get: (d) => d[at(d) + 3], set: (d, v) => { d[at(d) + 3] = v; }, lex: [tab, p + 3], help: 'Smaller values of the source do nothing', dynamic: (d) => ({ hidden: off(d) }) },
      ];
    });
  }
  const sendParam = (p, v, _d, ctx) => (p.lex ? value(p.lex[0], p.lex[1], v, ctx) : null);
  const nameField = (what) => ({ length: F.NAME, get: F.nameOf, set: (d, t) => { F.setName(d, t); return d; }, chars: /[\x20-\x7e]/, help: `Letters, digits, spaces and signs. The unit gets the name with the whole ${what} or when you store it` });

  // ---------------------------------------------------------------- effects
  function settingParam(a, s, tab) {
    const other = (d) => d[13] !== a.id, moves = F.MOVES.has(s.kind), k = (v) => clamp(v, 0, s.count - 1);
    const base = { key: `a${a.id}n${s.n}`, group: s.group, label: s.label, offset: F.settingAt(s.n), size: 2, get: (d) => F.word(d, F.settingAt(s.n)), set: (d, v) => { F.setWord(d, F.settingAt(s.n), k(v)); if (!L) F.linkPitch(d, s); }, lex: [tab, s.n], ...(!L && ['t:pitch', 't:cents', 't:glide'].includes(s.kind) ? { relayout: true } : {}), help: NOTES[s.label] ?? (moves && a.id !== 1 ? 'It follows the room size while they are linked' : /^sm|fine/.test(s.kind) ? 'At 48 kHz. At 44.1 kHz the time is 9 % longer' : '') };
    // One value holds 14 bits: a longer delay goes with the whole effect.
    const whole = s.count > 16384 ? { send: (v, ctx, d) => (v > 16383 ? effectMessages(d, tab === 4 ? 'B' : 'A', ctx) : [value(tab, s.n, v, ctx)]), help: 'Above 341 ms the whole effect is loaded again: a short pause' } : {};
    if (s.kind === 'n' || s.count > 260 || s.kind === 't:slope') return { ...base, ...whole, min: 0, max: s.count - 1, input: 'number', format: (v) => F.textOf(s, k(v)), dynamic: (d) => ({ hidden: other(d) }) };
    const list = moves ? null : F.listOf(s), long = s.count > 130 ? { control: 'list' } : {};
    return { ...base, ...long, options: list ?? range(s.count).map((v) => [v, String(v)]), dynamic: (d) => (other(d) ? { hidden: true } : { hidden: false, options: list ?? F.listOf(s, d) }) };
  }
  const algoLabel = (a) => `${a.name}${a.split ? ' (dual or cascade)' : ' (single)'}`;
  const targetsOf = (d) => (F.algo(d)?.settings ?? []).filter((s) => s.n < 34).map((s) => [s.n, s.label]);
  const effectParams = (at) => {
    const tab = at === 'B' ? 4 : 3;
    return [
      { key: 'algorithm', section: 'effect', group: 'Effect', label: 'Algorithm', offset: 13, options: ALGOS.map((a) => [a.id, algoLabel(a)]), relayout: true, help: 'Another algorithm starts with settings of the editor. The patches start empty',
        get: (d) => d[13], set: (d, v) => { if (d[13] !== v && ALGOS[v]) d.set(F.startEffect(m, v, F.nameOf(d))); }, send: (_v, ctx, d) => effectMessages(d, at, ctx) },
      ...ALGOS.flatMap((a) => a.settings.map((s) => ({ section: 'effect', ...settingParam(a, s, tab) }))),
      ...patchParams(4, tab + 2, targetsOf, range(34).map((n) => [n, `Setting ${n}`]), 'algorithm'),
    ];
  };
  const CHAINS = {
    0: ['IN', { label: '4 echoes', sub: '2 with feedback' }, 'Predelay', { label: 'Random reverb', sub: 'spin and wander' }, 'High cut', 'OUT'], 1: ['IN', 'Predelay', { label: 'Ambience', sub: 'early sound' }, { label: 'Reverb', sub: 'level' }, 'High cut', 'OUT'],
    2: ['IN', { label: '6 echoes', sub: '4 with feedback' }, 'Predelay', { label: 'Plate reverb' }, 'High cut', 'OUT'], 3: ['IN', 'De-emphasis', { label: 'Tone', sub: 'bass, treble' }, { label: 'Width', sub: 'spatial, shuffler' }, { label: 'Balance', sub: 'and rotate' }, 'Delay', 'Level', 'OUT'],
    4: ['IN', 'Band-pass', 'Predelay', { label: 'Pitch', sub: 'interval, fine, glide' }, 'Feedback', 'OUT'], 5: ['IN', { label: 'Flanger' }, { label: 'All-pass' }, { label: '2 delays', sub: 'and 2 across' }, { label: 'Feedback' }, 'Pan', 'OUT'],
    6: ['IN', 'Predelay', { label: 'Dense reverb', sub: 'one input' }, 'High cut', 'OUT'], 7: ['IN', 'Band-pass', 'Predelay', { label: 'Pitch', sub: 'interval, fine, glide' }, 'Feedback', 'OUT'], 8: ['IN', 'Delay', 'Compressor', 'Expander', 'OUT'],
    9: ['IN', { label: 'PONS', sub: 'dither, noise shaping' }, 'OUT'], 10: ['IN', 'Tone', { label: 'Spatial EQ' }, { label: 'Balance', sub: 'and rotate' }, 'Level', 'OUT'],
  };
  const first = (msgs, ok) => { for (const raw of msgs) { const x = parse(raw); if (x?.ok && ok(x)) return Uint8Array.from(x.data); } return null; };
  const isEffect = (x) => (x.kind === 'effect' || x.kind === 'liveEffect') && !!F.algo(x.data), isSetup = (x) => (x.kind === 'setup' || x.kind === 'liveSetup') && F.configOf(x.data) < 3;
  /** A change on the panel arrives as one value (Auto Mode: SysEx). */
  function receiveValue(x, d, base, tab, patches) {
    if (x?.kind !== 'value' || !x.ok || x.form > 1 || !d) return null;
    const o = Uint8Array.from(d);
    if (x.table === base) { if (base === 2 ? !levelReceive(o, x) : !F.algo(o).settings.some((s) => s.n === x.n)) return null; if (base !== 2) { F.setWord(o, F.settingAt(x.n), nearest(o, x)); if (!L) F.linkPitch(o, F.algo(o).settings.find((s) => s.n === x.n)); } if (base !== 2 || x.n < 20) return o; }
    const n = tab === 2 ? x.n - 20 : x.n; if (x.table !== tab || n < 0 || n >= 5 * patches) return x.table === base ? o : null;
    const i = Math.floor(n / 5), at = F.patchAt(o, i), k = n % 5; if (k === 4) return null; if (k === 2) F.setScale(o, i, x.value); else o[at + (k === 3 ? 3 : k)] = x.value;
    return o;
  }
  /** The unit sends 14 bits of a value: of the two that fit a long delay, the one nearer to the present value. */
  function nearest(o, x) { const s = F.algo(o).settings.find((y) => y.n === x.n), was = F.word(o, F.settingAt(x.n)), far = x.value + 16384; return far < s.count && Math.abs(far - was) < Math.abs(x.value - was) ? far : x.value; }
  function levelReceive(o, x) {
    const l = (F.LEVELS[F.configOf(o)] || []).find((y) => y.n === x.n); if (l) { o[l.at] = x.value; return true; }
    if (x.n === 1) o[15] = o[15] & 0xfc | x.value & 3; else if (x.n === 0) o[15] = o[15] & 0xf3 | (x.value & 3) << 2; else if (x.n === 18) o[15] = o[15] & 0xcf | (x.value & 3) << 4; else if (x.n === 13 || x.n === 14) o[x.n] = x.value; else if (x.n === 19) o[17] = x.value; else if (x.n === 30) o[16] = x.value; else return x.n >= 20 && x.n < 30;
    return true;
  }
  const effectOf = (at) => {
    const params = effectParams(at), other = at === 'B', tab = other ? 4 : 3;
    return {
      key: other ? 'effectB' : 'effectA', page: `Effect ${at}`, icon: '◆', label: `Effect ${at}`, size: EFFECT, cols: 5, init: () => F.startEffect(m, other ? 6 : 0),
      request: (ctx) => F.askLive(at, chOf(ctx)), match: (raw) => { const x = parse(raw); return x?.kind === 'liveEffect' && x.ok && x.at === at; }, decode: (raw) => Uint8Array.from(parse(raw).data), fetch: (api) => askLive(api, at),
      receive: (raw, d) => { const x = parse(raw); return x?.ok && x.kind === 'liveEffect' && x.at === at && F.algo(x.data) ? Uint8Array.from(x.data) : receiveValue(x, d, tab, tab + 2, 4); },
      params, sendParam, sections: [{ key: 'effect', label: 'Effect' }, { key: 'patches', label: 'Patches' }],
      groupInfo: { 'Patch 1': { note: 'A patch lets a MIDI controller, the LFO or a meter move a setting. The patches use the MIDI channel of the machine (Settings).' }, 'DC offset': { note: 'By hand: the two offsets below. Automatic: the unit finds them.' } },
      note: other ? 'Effect B plays only in a dual or cascade setup.' : 'Each change is heard at once. The first five algorithms need a single setup, the others a dual or cascade setup.',
      nameField: nameField('effect'), name: F.nameOf, category: () => 'none', patchKinds: ['effect'],
      sendAll: { label: 'Send', title: 'Send the whole effect to the unit. Nothing is stored', memory: false, build: (d, ctx) => effectMessages(d, at, ctx) },
      generator: fxGenerator({ params, alg: 'algorithm', label: 'Effect', send: 'all' }), actions: other ? [putBack] : [putBack, findChannel],
      galleries: [{ key: 'algorithms', page: 'Algorithms', after: 'effect', icon: '▦', param: 'algorithm', note: 'What each algorithm is made of. Choose one to start with it.', label: (v) => `${algoLabel(ALGOS[v])}: ${ALGOS[v].what}`, draw: ({ value: v }) => blockChain(CHAINS[v]) }],
      slots: {
        label: 'Registers and factory effects', banks: [[0, 'User effects'], [1, 'Factory effects']], count: (b) => (b ? m.effects : USER), slotLabel: (_b, i) => String(i + 1), names: (b) => (b ? m.effectNames : null), writable: (b) => !b, name: F.nameOf,
        note: (b) => `${b ? 'Edit reads the effect and plays it.' : 'Edit reads the register and plays it. Store writes the effect here.'} An effect for another configuration is read but not played.`,
        fetch: async (api, b, i) => {
          const c = await config(api);
          if (b && i > 127) { if ((m.algs[i] > 4) !== c > 0) throw new Error(HIDDEN); await api.g.client.send(Uint8Array.from(value(2, other ? 14 : 13, i, api.ctx)), { gapAfter: 2500 }); return askLive(api, at); }
          const d = Uint8Array.from(b ? await askFactory(api, 'effect', i) : await askStored(api, 'effect', i));
          if (!F.algo(d)) throw new Error(`${regName('effect', i)} is empty.`);
          if (F.algo(d).split !== c > 0 || (other && !c)) api.toast?.(`Not played: ${F.algo(d).name} needs a ${F.algo(d).split ? 'dual or cascade' : 'single'} setup.`, 'info', 6000); else { await unprotect(api); api.send(effectMessages(d, at, api.ctx)); }
          return d;
        },
        scanBank: async (api, b, onName) => { if (b) m.effectNames.forEach((n, i) => onName(i, n)); else for (const i of range(USER)) { const d = await askStored(api, 'effect', i); onName(i, F.nameOf(d) || '(empty)'); } },
        store: (b, i, ctx, d) => [F.storeMessage(d, i, chOf(ctx))], storeQuestion: (_b, i, _ctx, d) => `Store "${F.nameOf(d)}" in user effect ${i + 1}? It replaces what is there. Put back writes that again.`,
        stored: async (api, _b, i, d) => same(await askStored(api, 'effect', i).catch(() => null), d),
      },
      toSyx: (d, ctx) => F.liveMessage(at, d, chOf(ctx)), fromSyx: (msgs) => first(msgs, isEffect), toCommon, fromCommon,
    };
  };

  // ---------------------------------------------------------------- setup
  const METERS = { 0: ['Analog input', 'Digital input', 'Effect output'], 1: ['Input A', 'Input B', 'Output of the effect'], 2: ['Input', 'Between A and B', 'Output'] };
  const meter = (key, label, shift, n) => ({ key, section: 'setup', group: 'Meters', label, offset: 15, get: (d) => d[15] >> shift & 3, set: (d, v) => { d[15] = d[15] & ~(3 << shift) | v << shift; }, options: METERS[0].map((t, v) => [v, t]), lex: [2, n], dynamic: (d) => ({ options: (METERS[F.configOf(d)] || METERS[0]).map((t, v) => [v, t]) }) });
  const effectChoice = (key, label, at, n) => ({ key, section: 'setup', group: 'Setup', label, offset: at, options: effectList, control: 'list', help: 'The register or factory effect that this setup loads',
    // The unit reads its setup again with the effect and forgets changed patches and meters: they follow.
    send: (v, ctx, d) => [value(2, n, v, ctx), ...[...F.setupValues(d), ...F.patchValues(d)].map(([k, x]) => value(2, k, x, ctx))],
    dynamic: (d) => { const split = F.configOf(d) > 0, l = effectList.filter(([v]) => legal(v, split)); return { hidden: at === 14 && !split, options: l.some(([v]) => v === d[at]) ? l : [...l, [d[at], effectLabel(d[at])]] }; } });
  const levels = F.LEVELS.flatMap((list, c) => list.map((l) => ({ key: `c${c}n${l.n}`, section: 'setup', group: 'Levels', label: l.label, offset: l.at, options: F.listOf(l), lex: [2, l.n], dynamic: (d) => ({ hidden: F.configOf(d) !== c }) })));
  const setup = {
    key: 'setup', page: 'Setup', icon: '▣', label: 'Setup', size: SETUP, cols: 4, mainlib: false, init: () => F.startSetup(m), fetch: (api) => askLive(api, 'setup'),
    request: (ctx) => F.askLive('setup', chOf(ctx)), match: (raw) => { const x = parse(raw); return x?.kind === 'liveSetup' && x.ok; }, decode: (raw) => Uint8Array.from(parse(raw).data),
    receive: (raw, d) => { const x = parse(raw); return x?.ok && x.kind === 'liveSetup' && F.configOf(x.data) < 3 ? Uint8Array.from(x.data) : receiveValue(x, d, 2, 2, 2); },
    sections: [{ key: 'setup', label: 'Setup' }, { key: 'patches', label: 'Patches' }], sendParam,
    params: [
      { key: 'config', section: 'setup', group: 'Setup', label: 'Configuration', offset: 15, options: CONFIGS.map((t, v) => [v, t]), relayout: true, help: 'Another configuration starts with levels of the editor and its first factory effects',
        get: (d) => F.configOf(d), set: (d, v) => { if (F.configOf(d) === v) return; const n = F.startSetup(m, v, F.nameOf(d)); if (v && F.configOf(d)) { n[13] = d[13]; n[14] = d[14]; } n[15] = n[15] & 0xcf | d[15] & 0x30; n[16] = d[16]; n[17] = d[17]; d.set(n); }, send: (_v, ctx, d) => setupMessages(d, ctx) },
      effectChoice('effA', 'Effect A', 13, 13), effectChoice('effB', 'Effect B', 14, 14), ...levels,
      { key: 'lfoShape', section: 'setup', group: 'LFO', label: 'Shape', offset: 15, get: (d) => d[15] >> 4 & 3, set: (d, v) => { d[15] = d[15] & 0xcf | v << 4; }, options: ['Sine', 'Triangle', 'Square', 'Random'].map((t, v) => [v, t]), lex: [2, 18], help: 'The LFO is a source of the patches' },
      { key: 'lfoRate', section: 'setup', group: 'LFO', label: 'Speed', offset: 17, options: F.listOf({ kind: 'lfo', count: 250 }), control: 'list', lex: [2, 19] },
      meter('meterL', 'Left meter', 2, 0), meter('meterR', 'Right meter', 0, 1),
      { key: 'knob', section: 'setup', group: 'Setup', label: 'Soft knob', offset: 16, min: 0, max: L ? 11 : 127, input: 'number', get: (d) => Math.min(d[16], L ? 11 : 127), set: (d, v) => { d[16] = v; }, lex: [2, 30], help: 'The knob is a source of the patches' },
      ...patchParams(2, 2, levelTargets, L ? range(32).map((n) => [n, `Setting ${n}`]) : setupTargets(), 'configuration'),
    ],
    note: 'A setup holds the configuration, the levels and the numbers of its effects. The effects are on their own pages.',
    groupInfo: { 'Patch 1': { note: 'These patches use the SysEx channel of the unit.' } }, nameField: nameField('setup'), name: F.nameOf, actions: [putBack],
    sendAll: { label: 'Send', title: 'Load the setup and its effects. Nothing is stored', memory: false, build: (d, ctx) => setupMessages(d, ctx) },
    slots: {
      label: 'Registers and factory setups', banks: [[0, 'User setups'], [1, 'Factory setups']], count: (b) => (b ? m.setups : USER), slotLabel: (_b, i) => String(i + 1), names: (b) => (b ? m.setupNames : null), writable: (b) => !b, name: F.nameOf,
      note: (b) => (b ? `Edit reads the setup and plays it with its effects.${L ? ' Load 129 to 150 on the LARC.' : ''}` : 'Edit reads the register and plays it with its effects. Store writes the setup here, with the numbers of its effects.'),
      fetch: async (api, b, i) => {
        const d = Uint8Array.from(b ? await askFactory(api, 'setup', i) : await askStored(api, 'setup', i));
        if (F.configOf(d) > 2 || (!b && !F.nameOf(d))) throw new Error(`${regName('setup', i)} is empty.`);
        await unprotect(api); for (const x of setupMessages(d, api.ctx)) await api.g.client.send(Uint8Array.from(x), { gapAfter: gapAfter(x) });
        unit.config = F.configOf(d); for (const at of unit.config ? ['A', 'B'] : ['A']) api.g.setObjectData?.(`effect${at}`, await askLive(api, at), { fromUnit: true });
        return d;
      },
      scanBank: async (api, b, onName) => { if (b) m.setupNames.forEach((n, i) => onName(i, n)); else for (const i of range(USER)) { const d = await askStored(api, 'setup', i); onName(i, F.nameOf(d) || '(empty)'); } },
      store: (b, i, ctx, d) => [F.storeMessage(d, i, chOf(ctx))],
      storeQuestion: (_b, i, _ctx, d) => `Store "${F.nameOf(d)}" in user setup ${i + 1}? It replaces what is there. Put back writes that again.${live(d[13]) || (F.configOf(d) && live(d[14])) ? ' An effect of it is not in a register: store that effect first and choose it here, or the setup plays whatever was edited last.' : ''}`,
      stored: async (api, _b, i, d) => same(await askStored(api, 'setup', i).catch(() => null), d),
    },
    toSyx: (d, ctx) => F.liveMessage('setup', d, chOf(ctx)), fromSyx: (msgs) => first(msgs, isSetup),
  };

  // ---------------------------------------------------------------- program map
  const NOTHING = 255 << 8 | 255, mapKey = (kind, n) => kind << 8 | n;
  const MAP = [[NOTHING, 'Nothing'], ...setupList.map(([n, t]) => [mapKey(2, n), `Setup ${t}`]), ...effectList.flatMap(([n, t]) => [[mapKey(0, n), `Effect A: ${t}`], [mapKey(1, n), `Effect B: ${t}`]])], KNOWN = new Set(MAP.map(([v]) => v));
  const none = m.effects + USER, mapValue = (d, i) => { const v = d[2 * i] << 8 | d[2 * i + 1]; return KNOWN.has(v) ? v : NOTHING; }, putMap = (d, i, v) => d.set(v === NOTHING ? [0, none] : [v >> 8, v & 255], 2 * i);
  const map = {
    key: 'map', navGroup: 'unit', mainlib: false, page: 'Program map', icon: '☰', label: 'Program map', size: 256, cols: 4, init: () => { const d = new Uint8Array(256); range(128).forEach((i) => putMap(d, i, NOTHING)); return d; },
    fetch: async (api) => { const d = new Uint8Array(256); for (const i of range(128)) d.set(await askMap(api, i), 2 * i); return d; },
    receive: (raw, d) => { const x = parse(raw); if (x?.kind !== 'map' || !x.ok || !d || x.reg > 127) return null; const o = Uint8Array.from(d); o.set(x.data, 2 * x.reg); return o; },
    params: range(128).map((i) => ({ key: `pc${i}`, group: `Program changes ${16 * (i >> 4) + 1} to ${16 * (i >> 4) + 16}`, label: `Program ${i + 1}`, offset: 2 * i, get: (d) => mapValue(d, i), set: (d, v) => putMap(d, i, v), options: MAP, control: 'list', send: (_v, ctx, d) => [F.mapMessage(i, d[2 * i], d[2 * i + 1], chOf(ctx))] })),
    note: 'What each program change loads. The unit uses the map when "Program changes" is "Map" (Settings).',
    sendAll: { label: 'Send', title: 'Write the whole program map to the unit', memory: true, build: (d, ctx) => range(128).map((i) => F.mapMessage(i, d[2 * i], d[2 * i + 1], chOf(ctx))) },
    toSyx: (d, ctx) => Uint8Array.from(range(128).flatMap((i) => F.mapMessage(i, d[2 * i], d[2 * i + 1], chOf(ctx)))),
    fromSyx: (msgs) => { let o = null; for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'map' && x.ok && x.reg < 128) { o ??= map.init(); o.set(x.data, 2 * x.reg); } } return o; },
  };

  // ---------------------------------------------------------------- time code events: hours, minutes, seconds, frames, kind, number
  const EVENTS = ['Nothing', 'New event', 'Load a setup', 'Load effect A', 'Load effect B', 'Move a setting of A', 'Move a setting of B', 'Move a setting of the setup'], ALL = range(m.effects + USER).map((n) => [n, effectLabel(n)]);
  const events = {
    key: 'events', navGroup: 'unit', mainlib: false, page: 'Event list', icon: '≣', label: 'Event list', size: 300, cols: 6, notLive: true, init: () => new Uint8Array(300),
    fetch: async (api) => { const d = new Uint8Array(300); for (const i of range(50)) d.set((await askEvent(api, i)).data, 6 * i); return d; },
    params: range(50).flatMap((i) => {
      const base = { group: `Events ${10 * Math.floor(i / 10) + 1} to ${10 * Math.floor(i / 10) + 10}` }, n = i + 1;
      return [
        { ...base, key: `kind${i}`, label: `${n}: action`, offset: 6 * i + 4, options: EVENTS.map((t, v) => [v, t]), relayout: true, help: 'Over MIDI the unit takes only "Load effect A". Make the others on the unit', dynamic: (d) => { const v = d[6 * i + 4]; return { options: EVENTS.map((t, k) => [k, t]).filter(([k]) => k === 3 || k === v) }; } },
        ...['hours', 'minutes', 'seconds', 'frames'].map((t, k) => ({ ...base, key: `${t}${i}`, label: `${n}: ${t}`, offset: 6 * i + k, min: 0, max: [23, 59, 59, 29][k], input: 'number', dynamic: (d) => ({ hidden: !d[6 * i + 4] }) })),
        { ...base, key: `eff${i}`, label: `${n}: effect`, offset: 6 * i + 5, options: ALL, control: 'list', dynamic: (d) => (d[6 * i + 4] === 2 ? { options: setupList } : { hidden: d[6 * i + 4] !== 3 && d[6 * i + 4] !== 4 }) },
      ];
    }),
    note: 'What the unit does at a time of the time code. Send writes the events with "Load effect A" and leaves the others as they are. Clear events on the unit.',
    sendAll: { label: 'Send', title: 'Write the events that load effect A into the unit', memory: true, build: (d, ctx) => range(50).filter((i) => d[6 * i + 4] === 3).map((i) => F.eventMessage(i, d.slice(6 * i, 6 * i + 4), d[6 * i + 5], chOf(ctx))) },
    toSyx: (d, ctx) => Uint8Array.from(range(50).filter((i) => d[6 * i + 4] === 3).flatMap((i) => F.eventMessage(i, d.slice(6 * i, 6 * i + 4), d[6 * i + 5], chOf(ctx)))),
    fromSyx: (msgs) => { let o = null; const dec = (v) => 10 * (v >> 4) + (v & 15); for (const raw of msgs) { const x = parse(raw); if (x?.kind === 'event' && x.index < 50) { o ??= events.init(); o.set(x.data, 6 * x.index); } if (x?.kind === 'time' && x.ok && x.reg < 50) { o ??= events.init(); o.set([...x.data.slice(2, 6)].map(dec).concat(3, x.data[13]), 6 * x.reg); } } return o; },
  };

  // ---------------------------------------------------------------- settings of the unit
  const list = (...t) => t.map((x, v) => [v, x]), channels = range(17).map((v) => [v, v === 16 ? 'Omni' : `Channel ${v + 1}`]), decibels = F.listOf({ kind: 'io', count: 201 });
  const SET = [
    [7, 'MIDI', 'Changes on the unit', list('Are not sent', 'As NRPN', 'As SysEx', 'As program changes'), 'As SysEx: the editor follows the unit. The unit calls it Auto Mode'],
    ...(L ? [[8, 'MIDI', 'SysEx channel', channels, 'Change it on the unit: CTRL, page 5', true], [9, 'MIDI', 'Channel of machine A', channels], [10, 'MIDI', 'Channel of machine B', channels]] : [[8, 'MIDI', 'SysEx channel', channels, 'Change it on the unit: CONTROL, page 2', true], [9, 'MIDI', 'Channel of machine A', channels, 'For program changes and patches'], [10, 'MIDI', 'Channel of machine B', channels, 'For program changes and patches']]),
    [11, 'MIDI', 'Program changes', list('Ignored', 'Fixed', 'Map'), 'Fixed: 1 to 100 are the factory setups, 101 to 128 the first 28 user setups. On the channel of a machine they load effects'],
    [34, 'MIDI', 'Pause between dumps', list('2 ms', '50 ms', '100 ms', '200 ms')], [25, 'Memory', 'Storing and loads', list('Off', 'On'), L ? 'The unit calls it COPY PROTECT. Off stops every load over MIDI' : 'The unit calls it Copy Tools. Off stops every load over MIDI'],
    [35, 'Audio', 'Input', list('Analog', 'Digital', 'Analog and digital, or A analog and B digital', 'A digital and B analog'), 'The last two depend on the configuration of the setup'], [36, 'Audio', 'Other connectors', list('Same signal at both outputs', 'Insert before the effects', 'Insert after the effects, or between them', 'Insert after the effects (cascade)'), 'With a dual or cascade setup the unused input and output can be an insert'],
    [44, 'Audio', 'Input level left', decibels], [45, 'Audio', 'Input level right', decibels], [46, 'Audio', 'Output level left', decibels], [47, 'Audio', 'Output level right', decibels],
    [5, 'Audio', 'While an effect loads', list('Dry sound', 'Mute')], [6, 'Audio', L ? 'MUTE key' : 'BYPASS keys', list('Dry sound', 'Mute the input')],
    [39, 'Digital', 'Sample rate', list('48 kHz', '44.1 kHz'), 'For the analog input'], [37, 'Digital', 'Digital input', list('XLR', 'RCA', 'Optical')], [38, 'Digital', 'Output format', list('S/PDIF', 'AES')], [42, 'Digital', 'Copy protection of the output', list('Copies are allowed', 'One copy', 'No copy'), 'SCMS, for S/PDIF only'],
    [41, 'Digital', 'Emphasis bit of the output', list('Off', 'On')], [40, 'Digital', 'Analog emphasis', list('Off', 'On'), 'For the input and the output together'],
    [18, 'Time code', 'Event list', L ? list('Off', 'On', 'Snap') : list('Off', 'On'), 'On: the unit follows the time code'], [43, 'Panel', 'Panel lock', list('Off', 'On'), 'The editor can only unlock it'],
  ];
  const UNKNOWN = 0xffff, settings = {
    key: 'settings', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: 2 * SET.length, cols: 4, init: () => { const d = new Uint8Array(2 * SET.length); SET.forEach(([n], k) => F.setWord(d, 2 * k, { 25: 1, 44: 100, 45: 100, 46: 100, 47: 100, 5: 1, 6: 1, 7: 2 }[n] ?? 0)); return d; },
    fetch: async (api) => { const d = settings.init(); for (const [k, [n]] of SET.entries()) F.setWord(d, 2 * k, await askValue(api, 0, n)); return d; },
    receive: (raw, d) => { const x = parse(raw), k = SET.findIndex(([n]) => n === x?.n); if (x?.kind !== 'value' || !x.ok || x.form > 1 || x.table || k < 0 || !d) return null; const o = Uint8Array.from(d); F.setWord(o, 2 * k, x.value); return o; },
    params: SET.map(([n, group, label, options, help = '', readOnly], k) => ({ key: `s${n}`, group, label, offset: 2 * k, size: 2, options, help, lex: [0, n], ...(readOnly ? { readOnly } : {}), ...(n === 38 ? { relayout: true } : {}), ...(n === 42 ? { dynamic: (d) => ({ hidden: F.word(d, 2 * SET.findIndex(([x]) => x === 38)) !== 0 }) } : {}), ...(n === 11 && L ? { get: (d) => Math.min(2, F.word(d, 2 * k)), set: (d, v) => F.setWord(d, 2 * k, v) } : { get: (d) => F.word(d, 2 * k), set: (d, v) => F.setWord(d, 2 * k, v) }) })),
    sendParam: (p, v, _d, ctx) => (p.readOnly || v === UNKNOWN || (p.lex[1] === 43 && v) ? null : value(0, p.lex[1], v, ctx)), note: 'Each change is stored in the unit at once.',
    sendAll: { label: 'Send', title: 'Write the settings of the unit', memory: true, build: (d, ctx) => SET.flatMap(([n], k) => (n === 8 || n === 43 ? [] : [value(0, n, F.word(d, 2 * k), ctx)])) },
    toSyx: (d, ctx) => Uint8Array.from(settings.sendAll.build(d, ctx).flat()),
    fromSyx: (msgs) => { let o = null; for (const raw of msgs) { const x = parse(raw), k = SET.findIndex(([n]) => n === x?.n); if (x?.kind === 'value' && x.ok && !x.table && x.form < 2 && k >= 0) { o ??= settings.init(); F.setWord(o, 2 * k, x.value); } } return o; },
  };

  // ---------------------------------------------------------------- files, dumps
  const neverSend = (raw) => F.harmful(raw);
  const skipOnSend = (raw) => { const x = parse(raw); if (x?.ok && x.factory) return 'factory program(s)'; if (x?.kind === 'event') return 'event(s): the unit does not take them back'; if (x?.kind === 'request' || x?.kind === 'info') return 'request(s)'; return F.harmful(raw) ? `message(s) that the ${NAME} must not get` : null; };
  const rewriteOnSend = (raw, ctx) => { const x = parse(raw); if (!x || x.kind === 'event' || x.ch === chOf(ctx)) return null; const o = Uint8Array.from(raw); o[3] = o[3] & 0xf0 | chOf(ctx); return [o]; };
  function sendQuestion(msgs) {
    const l = msgs.map((raw) => parse(raw)).filter((x) => x?.ok && !x.factory), n = (f) => l.filter(f).length, s = (k, t) => (k ? `${k} ${t}${k > 1 ? 's' : ''}` : '');
    const what = [s(n((x) => x.kind === 'setup'), 'user setup'), s(n((x) => x.kind === 'effect'), 'user effect'), n((x) => x.kind === 'map') ? 'the program map' : '', s(n((x) => x.kind === 'time'), 'event'), n((x) => x.kind === 'value' && !x.table) ? 'the settings of the unit' : ''].filter(Boolean);
    return what.length ? { title: 'Replace memory', text: `Replace ${what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what.at(-1)}` : what[0]} on the ${NAME}?${l.some((x) => x.cls === 1) ? ' The editor reads the old registers first: Put back writes them again.' : ''}`, ok: 'Replace' } : null;
  }
  const titleOf = (x) => `"${F.nameOf(x.data)}"${x.data.length === EFFECT ? ` (${F.algo(x.data)?.name ?? 'unknown algorithm'})` : ''}`;
  function describe(raw) {
    const x = parse(raw); if (!x) return raw[0] === 0xf0 && raw[1] === 6 && raw[2] === 3 ? `${NAME} message` : null;
    if (x.kind === 'event') return `${NAME} event ${x.index + 1}: ${EVENTS[x.type] ?? 'unknown'}`; if (x.kind === 'request') return `${NAME} request ${x.op}`; if (x.kind === 'info') return `${NAME} answer`; if (!x.ok) return `${NAME} message (${x.kind === 'old' ? 'old form' : 'damaged'})`;
    if (x.kind === 'value') return `${NAME} value ${x.n} of table ${x.table} = ${x.value}`; if (x.kind === 'map') return `${NAME} program change ${x.reg + 1}`; if (x.kind === 'time') return `${NAME} event ${x.reg + 1}`;
    if (x.kind === 'liveSetup') return `${NAME} setup ${titleOf(x)}`; if (x.kind === 'liveEffect') return `${NAME} effect ${x.at} ${titleOf(x)}`;
    return `${NAME} ${x.factory ? `factory ${x.kind} ${x.reg + 1}` : regName(x.kind, x.reg).toLowerCase()} ${titleOf(x)}`;
  }
  function libraryItems(msgs) {
    const items = [], groups = new Map(), group = (key, label, object, raw) => { const g = groups.get(key) ?? { key, label, name: '', object, msgs: [] }; if (!groups.has(key)) { groups.set(key, g); items.push(g); } g.msgs.push(Uint8Array.from(raw)); };
    for (const raw of msgs) {
      const x = parse(raw); if (x?.kind === 'request' || x?.kind === 'info') continue;
      if (x?.ok && x.kind === 'map') group('map', 'Program map', 'map', raw); else if (x?.ok && (x.kind === 'event' || x.kind === 'time')) group('events', 'Event list', 'events', raw); else if (x?.ok && x.kind === 'value' && !x.table) group('settings', 'Settings', 'settings', raw);
      else if (x?.ok && (isEffect(x) || isSetup(x))) { const eff = x.data.length === EFFECT, own = x.cls === 0; items.push({ key: `${x.kind}${x.factory ? 'f' : ''}${own ? x.at : x.reg}`, label: own ? (eff ? `Effect ${x.at}` : 'Setup') : x.factory ? `Factory ${x.kind} ${x.reg + 1}` : regName(x.kind, x.reg), name: F.nameOf(x.data), object: eff ? (own && x.at === 'B' ? 'effectB' : 'effectA') : 'setup', data: Uint8Array.from(x.data), msgs: [Uint8Array.from(raw)] }); } else items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
    }
    for (const g of groups.values()) g.data = { map, events, settings }[g.object].fromSyx(g.msgs);
    return items;
  }
  const dumpSpec = (g) => ({
    text: 'The user setups and effects, the setup and the effects that play, the program map, the event list and the settings.', name: 'All registers', what: 'the registers and settings', notes: 'User setups and effects, what played, program map, event list, settings.',
    plan: async () => {
      const api = { g, ctx: g.ctx }, ch = chOf(g.ctx), c = await config(api);
      const bank = (what, key, k) => ({ label: `User ${what}s ${10 * k + 1} to ${10 * k + 10}`, read: async () => { const out = []; for (const i of range(10).map((x) => 10 * k + x)) { const d = await askStored(api, what, i); g.setSlotName?.(key, 0, i, F.nameOf(d) || '(empty)'); out.push(...F.storeMessage(d, i, ch)); } return out; } });
      const now = (what, label) => ({ label, read: async () => F.liveMessage(what, await askLive(api, what), ch) });
      return [...range(5).map((k) => bank('effect', 'effectA', k)), ...range(5).map((k) => bank('setup', 'setup', k)), now('setup', 'Setup that plays'), now('A', 'Effect A that plays'), ...(c ? [now('B', 'Effect B that plays')] : []),
        { label: 'Program map', read: async () => map.toSyx(await map.fetch(api), g.ctx) }, { label: 'Event list', read: async () => { const out = []; for (const i of range(50)) { const r = await g.client.request(Uint8Array.from(F.request(ASK.event, 0, i, ch)), { match: (_m, raw) => { const x = parse(raw); return x?.kind === 'event' && x.index === i; }, timeout: 2500 }); if (parse(r.raw ?? r).type) out.push(...(r.raw ?? r)); } return out.length ? out : null; } },
        { label: 'Settings', read: async () => settings.toSyx(await settings.fetch(api), g.ctx) }];
    },
  });

  // ---------------------------------------------------------------- Head Library translator
  const KIND = { 0: 'Hall', 1: 'Ambience', 2: 'Plate', 6: 'Chamber' }, FAMILY = 'lexicon-300';
  const find = (d, t) => F.algo(d).settings.find((s) => s.label === t || s.label.startsWith(t)), val = (d, t) => { const s = find(d, t); return s ? F.word(d, F.settingAt(s.n)) : undefined; }, textAt = (d, t) => { const s = find(d, t); return s ? F.textOf(s, val(d, t), d) : ''; }, part = (d, t) => { const s = find(d, t); return s ? val(d, t) / (s.count - 1) : undefined; };
  function toCommon(d) {
    const a = F.algo(d), effects = {}, db = (t) => { const x = textAt(d, t); return x === 'Flat' ? 0 : clamp(x === 'Cut' ? -1 : parseFloat(x) / 18, -1, 1); };
    if (KIND[a.id]) {
      const e = effects.reverb = { type: KIND[a.id], level: 1, seconds: parseFloat(textAt(d, 'Reverb time')), size: part(d, 'Room size'), preDelayMs: parseFloat(/\((.*)ms/.exec(textAt(d, 'Predelay'))?.[1] ?? textAt(d, 'Predelay')) }; e.time = clamp(e.seconds / 20, 0, 1); e.preDelay = clamp(e.preDelayMs / 250, 0, 1);
    } else if (a.id === 5) {
      const ms = val(d, 'Delay left') / 12, back = val(d, 'Feedback left') - 99; effects.delay = { type: a.name, level: 1, ms: Math.round(ms), time: clamp(ms / 2000, 0, 1), feedback: Math.abs(back) / 100 };
      if (val(d, 'Flange level left') !== 99) { effects.flanger = { type: 'FLANGER', level: 1, depth: Math.abs(val(d, 'Flange level left') - 99) / 99 }; effects.modulation = { ...effects.flanger }; }
    } else if (a.id === 4 || a.id === 7) effects.harmonizer = { type: 'PITCH SHIFT', level: 1, semitones: val(d, 'Interval') - 24 }; else if (a.id === 8) effects.compressor = { type: 'COMPRESSOR', level: 1, amount: part(d, 'Slope') };
    else if (a.id === 3 || a.id === 10) effects.eq = { type: 'STEREO ADJUST', level: 1, low: db('Bass'), high: db('Treble') };
    return { model: 1, kind: 'effect', name: F.nameOf(d), effects, extra: { family: FAMILY, model: NAME, algorithm: a.name, data: Array.from(d), match: hashBytes(d) } };
  }
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra, fx = c?.effects ?? {}, on = (k) => !!fx[k] && (fx[k].level ?? 1) > 0;
    if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === EFFECT && ALGOS[x.data[13]]) {
      const d = Uint8Array.from(x.data), from = Object.values(F.MODELS).find((y) => y.key === x.model) ?? m; if (from !== m) for (const i of range(4)) F.setScale(d, i, F.scaleFrom(m, F.percentOf(from, F.scaleOf(d, i))));
      r.mapped.push(from === m ? 'Effect (exact)' : 'Effect (the amounts of the patches fit this model)'); return { data: d, report: tidy(r) };
    }
    const mod = ['flanger', 'modulation', 'chorus', 'phaser'].find(on), kind = String(fx.reverb?.type ?? '').toLowerCase();
    const alg = on('reverb') ? (/ambi/.test(kind) ? 1 : /plate|spring/.test(kind) ? 2 : /chamber/.test(kind) ? 6 : 0) : on('delay') ? 5 : on('harmonizer') ? 4 : mod ? 5 : on('compressor') ? 8 : on('eq') ? 3 : 0;
    const d = F.startEffect(m, alg, String(c?.name ?? 'Init').normalize('NFKD').replace(/[^\x20-\x7e]/g, '')), put = (t, v, what) => { const s = find(d, t); if (s && Number.isFinite(v)) { F.setWord(d, F.settingAt(s.n), clamp(Math.round(v), 0, s.count - 1)); if (what) r.approximated.push(what); } };
    const near = (t, want) => { const s = find(d, t); let best = 0, off = Infinity; for (let v = 0; v < s.count; v++) { const y = parseFloat(F.textOf(s, v, d)); if (Math.abs(y - want) < off) { off = Math.abs(y - want); best = v; } } return best; };
    let used = [];
    if (on('reverb')) {
      const e = fx.reverb, s = e.seconds ?? (Number.isFinite(e.time) ? e.time * 20 : NaN), pre = e.preDelayMs ?? (Number.isFinite(e.preDelay) ? e.preDelay * 250 : NaN);
      if (Number.isFinite(e.size)) put('Room size', (find(d, 'Room size').count - 1) * clamp(e.size, 0, 1), 'Room size'); if (Number.isFinite(s)) put('Reverb time', near('Reverb time', s), 'Reverb time'); if (Number.isFinite(pre)) put('Predelay', alg === 1 ? pre * 12 : pre / 2, 'Reverb pre-delay');
      r.mapped.push(`Reverb as ${ALGOS[alg].name}`); used = ['reverb'];
    } else if (alg === 5) {
      const ms = fx.delay?.ms ?? (Number.isFinite(fx.delay?.time) ? fx.delay.time * 2000 : NaN);
      for (const s of ['left', 'right']) { if (on('delay') && Number.isFinite(ms)) put(`Delay ${s}`, ms * 12, 'Delay time'); if (on('delay') && Number.isFinite(fx.delay.feedback)) put(`Feedback ${s}`, 99 + 95 * clamp(fx.delay.feedback, 0, 1), 'Delay feedback'); if (mod) { put(`Base delay ${s}`, 96); put(`Flange level ${s}`, 99 + 99 * clamp(fx[mod].depth ?? 0.6, 0, 1), 'Flanger'); } }
      r.mapped.push(`${on('delay') ? 'Delay' : 'Modulation'} as Dual Delays`); used = [...(on('delay') ? ['delay'] : []), ...(mod ? [mod, 'modulation', 'chorus', 'flanger'] : [])];
    } else if (alg === 4) { const n = Number(fx.harmonizer.semitones ?? fx.harmonizer.interval ?? 0); for (const t of ['Interval, left or both', 'Interval right']) put(t, 24 + clamp(Number.isFinite(n) ? n : 0, -24, 12), 'Pitch interval'); r.mapped.push('Pitch shift'); used = ['harmonizer']; } else if (alg === 8) { put('Slope', 254 * clamp(fx.compressor.amount ?? 0.6, 0, 1), 'Compressor'); r.mapped.push('Compressor'); used = ['compressor']; } else if (alg === 3) { const g = (v) => 25 + 24 * clamp(Number(v) || 0, -1, 1); put('Bass, stereo', g(fx.eq.low), 'Bass'); put('Treble, stereo', g(fx.eq.high), 'Treble'); r.mapped.push('Equalizer as Stereo Adjust'); used = ['eq']; }
    for (const k of Object.keys(fx)) if (!used.includes(k)) r.dropped.push(`Effect ${k}`); if (!used.length) r.dropped.push(`No effect in the source that the ${NAME} has`);
    return { data: d, report: tidy({ ...r, approximated: [...new Set(r.approximated)] }) };
  }

  // ---------------------------------------------------------------- simulator
  function simulate() {
    const demo = (i) => F.startEffect(m, i % 11, `DEMO ${i + 1}`), st = { protect: 0, ch: 0, setup: F.startSetup(m, 1, 'DEMO SETUP'), A: F.startEffect(m, 6, 'DEMO CHAMBER'), B: F.startEffect(m, 5, 'DEMO DELAYS'), slotA: null, slotB: null, setups: range(USER).map((i) => (i < 6 ? F.startSetup(m, i % 3, `DEMO SETUP ${i + 1}`) : F.startSetup(m, 0, ''))), effects: range(USER).map((i) => (i < 22 ? demo(i) : F.startEffect(m, 0, ''))), map: Uint8Array.from(map.init()), events: range(50).map(() => [0, 0, 0, 0, 0, 0]), words: range(m.words).map((n) => ({ 44: 100, 45: 100, 46: 100, 47: 100, 5: 1, 6: 1 }[n] ?? 0)) };
    st.setup[13] = LIVE; st.setup[14] = LIVE + 1; st.words[25] = 1;
    const effect = (n) => (n >= LIVE ? (n === LIVE ? st.slotA ?? st.A : st.slotB ?? st.B) : n >= m.effects ? st.effects[n - m.effects] : F.startEffect(m, m.algs[n] ?? 0, m.effectNames[n])).slice(), split = () => F.configOf(st.setup) > 0;
    const factory = (n) => { const s = F.startSetup(m, 0, m.setupNames[n]); s[13] = m.algs.findIndex((a) => a < 5); return s; }, put = (at, n) => { const d = effect(n); if (F.algo(d).split === split()) { st[at] = d; st.setup[at === 'B' ? 14 : 13] = n; } };
    const patch = (d, i, k) => { const at = F.patchAt(d, i); return k === 2 ? F.scaleOf(d, i) : k === 4 ? 0 : d[at + k]; }, putPatch = (d, n, v) => { const i = Math.floor(n / 5), k = n % 5, at = F.patchAt(d, i); if (k === 2) F.setScale(d, i, v); else if (k < 4) d[at + k] = v; };
    const level = (n) => (F.LEVELS[F.configOf(st.setup)] || []).find((l) => l.n === n), setupValue = (n) => (n === 12 ? F.configOf(st.setup) : n === 13 || n === 14 ? st.setup[n] : n >= 20 && n < 30 ? patch(st.setup, Math.floor((n - 20) / 5), n % 5) : Object.fromEntries(F.setupValues(st.setup))[n] ?? 0);
    const get = (t, n) => (t === 0 ? st.words[n] : t === 2 ? setupValue(n) : t === 3 || t === 4 ? (n < 34 ? F.word(st[t === 4 ? 'B' : 'A'], F.settingAt(n)) : 0) : t === 5 || t === 6 ? patch(st[t === 6 ? 'B' : 'A'], Math.floor(n / 5), n % 5) : 0) ?? 0;
    return { state: st, handle(raw) {
      const x = parse(raw), ch = st.ch, out = (b) => [Uint8Array.from(b)]; if (!x || x.ch !== ch) return []; const stored = (d, i, fac) => { const b = F.storeMessage(d, i, ch); if (fac) { b[4] += 0x20; } return out(b); };
      if (x.kind === 'request' && x.ok) {
        const { op, n, sub } = x;
        if ((op === 4 && n < Math.min(128, m.setups)) || (op === 5 && n < Math.min(128, m.effects))) return stored(op === 4 ? factory(n) : effect(n), n, true); if ((op === 6 || op === 7) && n < USER) return stored((op === 6 ? st.setups : st.effects)[n], n);
        if (op === 8 || op === 9) { const what = op === 8 || sub === 2 ? 'setup' : sub === 4 ? 'B' : 'A'; return what === 'B' && !split() ? [] : out(F.liveMessage(what, st[what], ch)); }
        if (op === 11 && n < 128) return out(F.mapMessage(n, st.map[2 * n], st.map[2 * n + 1], ch)); if (op === 13 && n < 50) { const e = st.events[n]; return out([0xf0, 0x7e, ch, 4, 7, ...e.slice(0, 4), 0, n, 0x0a, 6, 0, 3, 0, e[4], 0, e[5] & 15, e[5] >> 4, ...range(12).map(() => 0), 0xf7]); }
        if (op === 14) return out(F.valueMessage(sub, n, get(sub, n), ch)); if (op === 16) { const b = F.valueMessage(sub, 0, sub ? 30 : m.words, ch); b[4] += 0x20; return out(b); }
        return [];
      }
      if (!x.ok) return [];
      if (x.kind === 'value' && x.form < 2) {
        const { table: t, n, value: v } = x, at = t === 4 || t === 6 ? 'B' : 'A';
        if (!t) st.words[n] = v; else if (t === 2) { if (n === 13) put('A', v); else if (n === 14 && split()) put('B', v); else if (n >= 20 && n < 30) putPatch(st.setup, n - 20, v); else { const l = level(n); if (l) st.setup[l.at] = v; else levelReceive(st.setup, x); } } else if (t < 5) { if (n < 34) F.setWord(st[at], F.settingAt(n), v); } else if (t < 7 && n < 20) putPatch(st[at], n, v);
        return [];
      }
      if (!st.words[25]) return [];
      if (x.kind === 'liveSetup' && F.configOf(x.data) < 3) { st.setup = Uint8Array.from(x.data); if (F.configOf(st.setup)) st.setup[14] = LIVE + 1; for (const l of F.LEVELS[F.configOf(st.setup)]) if (l.kind === 'mix') st.setup[l.at] = 0; if (F.algo(st.A).split !== split()) { st.A = F.startEffect(m, split() ? 6 : 0); st.B = F.startEffect(m, 6); } }
      if (x.kind === 'liveEffect' && F.algo(x.data)) { const d = Uint8Array.from(x.data); if (L) st[`slot${x.at}`] = d; else if (F.algo(d).split === split()) { st[x.at] = d; st.setup[x.at === 'B' ? 14 : 13] = LIVE + (x.at === 'B' ? 1 : 0); } }
      if (x.kind === 'setup' && x.reg < USER) st.setups[x.reg] = Uint8Array.from(x.data); if (x.kind === 'effect' && x.reg < USER) st.effects[x.reg] = Uint8Array.from(x.data);
      if (x.kind === 'map' && x.reg < 128) st.map.set(x.data, 2 * x.reg); if (x.kind === 'time' && x.reg < 50) st.events[x.reg] = [...x.data.slice(2, 6)].map((v) => 10 * (v >> 4) + (v & 15)).concat(3, x.data[13]);
      return [];
    } };
  }

  const effectA = effectOf('A'), effectB = effectOf('B');
  const def = {
    coverage, unitSetup, midiNotes, sysex: { manufacturer: [0x06], model: 0x03 }, keyboard: false, identity: false, minGap: 15, gapAfter,
    requests: [{ label: 'Setup', bytes: (ctx) => F.askLive('setup', chOf(ctx)), timeout: 2500 }, { label: 'Effect A', bytes: (ctx) => F.askLive('A', chOf(ctx)), timeout: 2500 }, ...range(USER).map((i) => ({ label: `User effect ${i + 1}`, bytes: (ctx) => F.request(ASK.userEffect, 0, i, chOf(ctx)), timeout: 2500 })), ...range(USER).map((i) => ({ label: `User setup ${i + 1}`, bytes: (ctx) => F.request(ASK.userSetup, 0, i, chOf(ctx)), timeout: 2500 }))],
    completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry),
    isOwn: (raw) => !!parse(raw), isRequest: (raw) => parse(raw)?.kind === 'request', recognise: (raw) => { const x = parse(raw); return !!x && x.kind !== 'other'; },
    describe, libraryItems, simulate, neverSend, skipOnSend, rewriteOnSend, sendQuestion, beforeWrite, afterSend, objects: [setup, effectA, effectB, map, events, settings],
  };
  return { def, _test: { F, m, unit, simulate, describe, libraryItems, gapAfter, beforeWrite, afterSend, putBack, findChannel, toCommon, fromCommon, dumpSpec, setupMessages, effectMessages, askLive, unprotect } };
}
