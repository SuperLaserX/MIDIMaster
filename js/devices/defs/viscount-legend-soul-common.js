// Viscount Legend Soul 273, Legend Soul 261, Legend 273 and Legend 261: the editor. Messages and values are from the units' own program (1.07); see docs/devices/viscount-legend-soul.md.
import { startTransfer } from '../generic/dumpjob.js';
import * as P0 from './viscount-legend-soul-params.js';
import { msg, flat, isOurs, OPEN, ASK, live, organMessages, setting, KEEP_SETTINGS, editMessage, programMessages, presetMessages, one, custom, nameMessage, choose, contactMessage, contactMessages, KEEP_CONTACTS, parse, refused, things, whole, idOf, putBlock, startOf } from './viscount-legend-soul-messages.js';
import { programTranslator, presetTranslator } from './viscount-legend-soul-translate.js';

const { range, UNITS, typeName, P, SIZE, PROGRAMS, NAMES, FX_KINDS, BARSETS, ORGANS, clean, nameOf, setName, clamp } = P0, u8 = (a) => Uint8Array.from(a), equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
const three = (n) => String(n + 1).padStart(3, '0'), C = ['Custom 1', 'Custom 2'], TITLE = { reverb: 'Custom reverb', vc: 'Custom vibrato', fx: 'Custom effect', rotary: 'Custom rotary/amp', organ: 'Organ model', settings: 'Settings', contacts: 'Contacts' };
const placeOf = (t) => (t.kind === 'program' ? (t.stored ? `program ${three(t.n)}` : 'the current program') : t.kind === 'preset' ? `preset ${t.data[1] + 1} (${BARSETS[t.data[0] >> 1]}, ${t.data[0] & 1 ? 'lower' : 'upper'})` : t.kind === 'fx' ? `${FX_KINDS[t.data[0]]}, ${C[t.data[1]]}` : t.kind === 'organ' ? `the model ${ORGANS[t.data[0]][2]}` : t.kind === 'settings' || t.kind === 'contacts' ? `the ${t.kind}` : `${TITLE[t.kind]} ${t.data[0] + 1}`);
const describe = (raw) => { const m = parse(raw); if (!m) return null; return `Legend Soul ${{ program: `program: ${m.what === 'program' ? nameOf(m.data) : ''}`, live: `setting ${m.at}`, setting: `general setting ${m.n}`, settings: 'general settings', store: `store: ${m.kind}`, name: `name: ${m.text}`, listName: `name: ${m.text}`, ask: 'request', open: m.on ? 'editor opens' : 'editor closes', hello: 'answer to the editor', effect: 'effect', bars: 'drawbar preset', barsName: 'name of a drawbar preset', setBars: 'drawbar preset', setBarsName: 'name of a drawbar preset', block: TITLE[m.of], one: `${TITLE[m.of]}: value ${m.i}`, customName: `${TITLE[m.of]}: name`, contact: 'contact order', end: 'end of a list', other: `message ${m.op}` }[m.what]}`; };
/** The unit writes its memory after a store; a new organ model takes a moment. */
const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; if (!m) return (b[0] & 0xf0) === 0xc0 ? 200 : 0; return m.what === 'store' ? (m.kind === 'contacts' ? 600 : 100) : m.what === 'program' ? 60 : m.what === 'live' && (m.at === P.model || m.at === P.pedal) ? 100 : m.what === 'live' ? 5 : 3; };

export function makeDef(id) {
  const U = UNITS[id], NAME = U.name, NO_ANSWER = `No answer. Connect [USB TO HOST] of the ${NAME} to the computer, and choose its second USB port here (Editor).`;
  // ---------------------------------------------------------------- what the editor knows of the unit, for one connection
  const unit = { who: null, names: {}, now: 0, undo: [], busy: 0, plays: null, back: [] }; let session; const forget = () => Object.assign(unit, { who: null, names: {}, now: 0, undo: [], plays: null, back: [] }), watched = new WeakSet();
  const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
  async function ready(api) {
    same(api.ctx); if (api.g.transport?.on && !watched.has(api.g)) { watched.add(api.g); const off = api.g.transport.on('connection', forget); api.g.on?.('destroyed', () => { forget(); off?.(); }); }
    if (unit.who) return unit.who; let who = null; for (let k = 0; k < 2 && !who; k++) { try { const r = await api.g.client.request(OPEN, { match: (_m, raw) => parse(raw)?.what === 'hello', timeout: 1200 }); who = parse(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } }
    if (!who) throw new Error(NO_ANSWER); if (who.type !== U.type) throw new Error(`This is a ${typeName(who.type)}. Choose that editor.`); unit.who = who; await readNames(api); return who;
  }
  async function ask(api, bytes, ok) { for (let k = 0; ; k++) { try { const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && ok(m); }, timeout: 1500 }); return parse(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; if (k) throw new Error(`${NO_ANSWER} Or read again.`); } } }
  /** The names of the presets, as the unit has them now. */
  async function readNames(api, only) {
    for (const key of only ? [only] : Object.keys(NAMES)) {
      const got = [], fx = /^fx/.test(key); let end = false; try { await api.g.client.request(fx ? ASK.names.fx(Number(key[2])) : ASK.names[key](), { timeout: 1500, quiet: 1500, match: () => false, complete: () => end, collect: (_m, raw) => { const m = parse(raw); if (m?.what === 'end') { end = true; return true; } if (m?.what !== 'listName' || m.of !== key) return false; got[m.n] = m.text; return true; } }); } catch (err) { if (err?.cancelled) throw err; } unit.names[key] = got;
    }
  }
  const readPlays = async (api) => { const m = await ask(api, ASK.program(), (x) => x.what === 'program'); unit.now = m.n; return m; };
  /** With Lock model on, or a recall switch off, the unit keeps its own values in place of those of a program. For reads and stores the editor sets them for a moment (not stored); it gets the messages that set them back. */
  async function recallAll(api) { const s = await readSettings(api), wants = [[0x14, 0], ...range(10).map((i) => [0x39 + i, 1])].filter(([n, v]) => s[P0.settingAt(n)] !== v); await sendAll(api, wants.map(([n, v]) => setting(n, v))); return wants.map(([n]) => setting(n, s[P0.settingAt(n)])); }
  /** Reading a stored program loads it, so what plays now is read first and put back. */
  async function apart(api, job) {
    const was = await readPlays(api); unit.busy++; let back = []; try { back = await recallAll(api); return await job(was); } finally { try { if (unit.now !== was.n) await load(api, was.n); await api.g.client.send(editMessage(was.data, was.n)); await sendAll(api, back); } finally { unit.busy--; } }
  }
  async function load(api, n) { const m = await ask(api, ASK.load(n), (x) => x.what === 'program' && x.n === n); unit.now = n; return m.data; }
  const readPreset = async (api, bank, n) => { const d = P0.initPreset(bank, n), g = bank >> 1, mine = (what) => (x) => x.what === what && x.bank === bank && x.n === n; d.set((await ask(api, ASK.bars(g, bank & 1, n), mine('bars'))).data, P0.PB); const t = await ask(api, ASK.barsName(g, bank & 1, n), mine('barsName')); return setName(d, String.fromCharCode(...t.chars.filter((c) => c)), 2); };
  const readCustom = async (api, kind, k, c) => { const key = kind === 'fx' ? `fx${k}` : kind, m = await ask(api, kind === 'fx' ? ASK.fx(k, c) : ASK[kind](c), (x) => x.what === 'block' && x.of === kind && x.c === c && (kind !== 'fx' || x.k === k)), d = putBlock(startOf({ of: kind, k, c }), m); if (kind === 'organ') return d; await readNames(api, key); return setName(d, unit.names[key]?.[c] ?? C[c], kind === 'fx' ? 2 : 1); };
  const readSettings = async (api) => (await ask(api, ASK.settings(), (x) => x.what === 'settings')).data;
  /** What is in a place now; null: the unit does not tell it. */
  const readThing = async (api, t) => { const d = t.data; return t.kind === 'program' ? load(api, t.n) : t.kind === 'preset' ? readPreset(api, d[0], d[1]) : t.kind === 'settings' ? readSettings(api) : t.kind === 'contacts' ? null : t.kind === 'fx' ? readCustom(api, 'fx', d[0], d[1]) : readCustom(api, t.kind, 0, d[0]); };

  // ---------------------------------------------------------------- storing, the backup, Put back
  const params = P0.programParams(U, () => unit.names), setParams = P0.settingsParams(U), useless = (d, p) => !d[3] && (p.n === 5 || p.n === 9);
  const settingMessages = (d) => { const list = setParams.filter((p) => P0.settingAllows(p.n, d[p.offset]) && !useless(d, p)), parts = list.filter((p) => P0.CHANNELS.includes(p.n)); return [...parts.map((p) => setting(p.n, 0)), ...list.map((p) => setting(p.n, d[p.offset]))]; };
  const storeOf = (t) => (t.kind === 'program' ? (t.stored ? programMessages(t.n, t.data) : [editMessage(t.data)]) : t.kind === 'preset' ? presetMessages(t.data) : t.kind === 'settings' ? [...settingMessages(t.data), KEEP_SETTINGS] : t.kind === 'contacts' ? contactMessages(t.data) : custom[t.kind](t.data));
  const kept = (t) => t.kind !== 'program' || t.stored, wanted = (msgs) => things(msgs).things.filter((t) => kept(t) && whole(t)), count = (l) => (l.length === 1 ? placeOf(l[0]) : `${l.length} places`);
  async function keep(g, name, msgs, notes) { if (!g.host?.library?.put || !msgs.length) return; await g.host.library.put({ device: g.entry.id, name, bytes: flat(msgs), kind: 'sysex', notes: `${NAME}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
  /** What plays now, if the messages leave another program there: it is put back after them. */
  async function playsFor(api, msgs) { const all = things(msgs).things, moves = all.filter((t) => t.kind === 'preset' || t.kind === 'program'); unit.plays = !moves.length || all.some((t) => t.id === 'program:edit') || (moves.length === 1 && moves[0].kind === 'program') ? null : await readPlays(api); }
  async function recallFor(api, list) { const back = list.some((t) => t.kind === 'program') ? await recallAll(api) : []; unit.back = list.some((t) => t.kind === 'settings') ? [] : [...unit.back, ...back]; }
  /** Before a write: read what it replaces, into the Branch Library and for "Put back". A drawbar preset goes in through the organ that plays, so that program is put back afterwards. */
  async function beforeWrite(api, msgs) {
    const list = wanted(msgs); if (!list.length) return true; await ready(api); const undo = [], read = async () => { for (const t of list) { const d = await readThing(api, t); if (d) undo.push({ ...t, data: d, seen: new Set(['all']) }); } }; await playsFor(api, msgs); if (list.some((t) => t.kind === 'program')) { await apart(api, read); await recallFor(api, list); } else await read();
    if (undo.length) { const out = undo.flatMap(storeOf); await keep(api.g, `Before a store: ${count(undo)}`, out, 'what a store replaced. Send it to put it back.'); unit.undo.push(out); if (unit.undo.length > 10) unit.undo.shift(); } return true;
  }
  /** Is it there? Numbers of 32 bits come back as they went out; a setting of another model is not taken. */
  const matches = (t, back) => { if (t.kind === 'settings') return setParams.every((p) => !P0.settingAllows(p.n, t.data[p.offset]) || useless(t.data, p) || t.data[p.offset] === back[p.offset]); if (t.kind === 'program') return equal(t.data, clean(back)); if (t.kind === 'preset') return equal(t.data, back); const s = things(custom[t.kind](t.data)).things[0], r = things(custom[t.kind](back)).things[0]; return equal(s.data, r.data); };
  async function afterSend(api, msgs) {
    same(api.ctx); const list = wanted(msgs), lost = [], unread = []; if (!list.length) return { lost, unread }; const names = new Set(list.filter((t) => t.kind !== 'program' && t.kind !== 'preset').map((t) => (t.kind === 'fx' ? `fx${t.data[0]}` : t.kind)).filter((k) => NAMES[k])); for (const k of names) delete unit.names[k];
    try {
      await ready(api); const look = async () => { for (const t of list) { if (t.kind === 'contacts') continue; if (!matches(t, await readThing(api, t))) { await sendAll(api, storeOf(t)); if (!matches(t, await readThing(api, t))) lost.push(placeOf(t)); } } };
      if (list.some((t) => t.kind === 'program')) await apart(api, look); else await look(); if (unit.plays) { await api.g.client.send(editMessage(unit.plays.data, unit.plays.n)); unit.plays = null; } await sendAll(api, unit.back.splice(0)); for (const k of names) if (!unit.names[k]) await readNames(api, k);
    } catch (err) { if (err?.cancelled) throw err; unread.push(count(list)); }
    return { lost, unread };
  }
  const sendAll = async (api, msgs) => { for (const m of msgs) await api.g.client.send(m); };
  /** One store that the editor makes by itself, with the backup before it. */
  async function put(api, msgs) { await beforeWrite(api, msgs); await sendAll(api, msgs); return afterSend(api, msgs); }
  const told = (api, r, good) => { const bad = [...r.lost, ...r.unread]; api.toast(bad.length ? `Not stored: ${bad.join(', ')}.` : good, bad.length ? 'warn' : 'good', bad.length ? 10000 : 3000); return !bad.length; };
  const putBack = { label: 'Put back', title: 'Undo the last store: write what it replaced', sends: true, available: () => unit.undo.length > 0, run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false; await ready(api); await playsFor(api, last); await recallFor(api, wanted(last));
    await sendAll(api, last); unit.undo.splice(unit.undo.indexOf(last), 1); const ok = told(api, await afterSend(api, last), 'The last store is undone.'); api.g.emit?.('refresh'); return ok; } };
  const stored = async (api, msgs) => { const r = await afterSend(api, msgs); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; };

  // ---------------------------------------------------------------- the program
  const current = (d) => Object.assign(editMessage(d, unit.now), { sendKey: 'program' }), byAt = new Map(params.map((p) => [p.at, p]));
  /** After a whole program the unit tells its settings again. It starts with "effect off", which is so for a moment only, and Destination, upper follows at once. */
  let pause = null;
  /** One message of the unit in the program page, or null. */
  function hear(raw, d) {
    if (unit.busy) return null; const m = raw[0] === 0xf0 ? parse(raw) : null; if (!m) return null; if (m.what === 'program') { unit.now = m.n; return u8(m.data); } if (!d) return null; const o = u8(d);
    if (m.what === 'effect') { if (m.kind > 5) return null; o.set([m.kind, m.fx, m.amount, m.rate, m.flag], P.fxKind); return o; } if (m.what === 'setting' && m.n === 0x19 && m.v < 4) { o[P.thudTime] = m.v; return o; }
    if (m.what !== 'live' || !(byAt.has(m.at) || m.at === P.type)) return null; if (m.at === P.pedal) byAt.get(P.pedal).set(o, m.v); else o[m.at] = m.v;
    if (m.at === P.fxOn) pause = { was: d[P.fxOn], at: Date.now() }; else { if (m.at === P.upper && pause && Date.now() - pause.at < 100) o[P.fxOn] = pause.was; pause = null; } return o;
  }
  const programPart = programTranslator(U), presetPart = presetTranslator(), nameIn = (ctx, key, b, i) => String(ctx?.names?.[key]?.get?.(`${b}:${i}`) || '').trim();
  const program = {
    key: 'program', page: 'Program', navGroup: 'sounds', icon: '♫', label: 'Program', size: SIZE, init: () => P0.initProgram(), params, cols: 4, namesFrom: ['program'], category: () => 'organ', name: (d) => nameOf(d), setName, nameField: { length: P0.NAME, get: (d) => nameOf(d), set: (d, t) => setName(d, t), help: 'Up to 20 letters, digits and signs', send: (d) => current(d) },
    sections: [{ key: 'organ', label: 'Organ' }, { key: 'effects', label: 'Effects' }, { key: 'pedals', label: 'Pedals and outputs' }], layout: P0.PROGRAM_GROUPS.map((group) => ({ group })), groupInfo: { 'Drawbars and keys': { note: 'The drawbars themselves are not part of a program.' } }, ...programPart,
    note: 'Changes play at once and are not stored. Store keeps them. Some settings send the whole program: held notes stop.', fetch: async (api) => { await ready(api); return (await readPlays(api)).data; }, receive: (raw, d) => hear(raw, d),
    sendParam: (p, _v, d) => (p.key === 'organ' ? organMessages(d[P.type], d[P.model]) : p.key === 'fx.kind' ? [live(P.fxKind, d[P.fxKind]), live(P.fx, d[P.fx])] : p.at === P.thudTime ? setting(0x19, d[p.at]) : P0.LIVE.has(p.at) && !(d[P.rotary] < 2 && (p.at === P.brake || p.at === P.memphis)) ? live(p.at, p.get ? p.get(d) : d[p.at]) : current(d)),
    sendAll: { label: 'Send', memory: false, title: 'Send the whole program: it plays at once', build: (d) => editMessage(d, unit.now) }, toSyx: (d) => editMessage(d), fromSyx: (msgs) => things(msgs).things.find((t) => t.kind === 'program')?.data ?? null, actions: [putBack],
    slots: {
      label: 'Programs', banks: [[0, 'Programs']], count: PROGRAMS, slotLabel: (_b, i) => three(i), name: (d) => nameOf(d), scanNote: () => 'The sound does not change.', scanBank: async (api, _b, onName) => { await ready(api); for (const i of range(PROGRAMS)) onName(i, (await ask(api, ASK.name(i), (m) => m.what === 'name' && m.n === i)).text); },
      fetch: async (api, _b, i) => { await ready(api); return apart(api, () => load(api, i)); }, recall: (_b, i) => [ASK.load(i)], play: async (api, _b, i) => { await ready(api); return load(api, i); }, store: (_b, i, _ctx, d) => programMessages(i, d), storeQuestion: (_b, i, ctx, d) => { const was = nameIn(ctx, 'program', 0, i); return `Store "${nameOf(d)}" in program ${three(i)}? It replaces ${was ? `"${was}"` : 'that program'}.`; }, stored: (api, _b, i, d) => stored(api, programMessages(i, d)),
    },
  };

  // ---------------------------------------------------------------- the drawbar presets
  const page = { generator: false, mainlib: false }, placed = (d, bank, i) => { const o = u8(d); o[0] = Number(bank); o[1] = i; return o; };
  const preset = {
    key: 'preset', page: 'Drawbar presets', navGroup: 'sounds', icon: '▥', label: 'Drawbar preset', size: P0.PRESET_SIZE, init: () => P0.initPreset(), params: P0.PRESET_PARAMS, cols: 9, notLive: true, generator: false, namesFrom: ['preset'], category: () => 'organ', name: (d) => nameOf(d, 2), setName: (d, t) => setName(d, t, 2), nameField: { length: P0.NAME, get: (d) => nameOf(d, 2), set: (d, t) => setName(d, t, 2), help: 'Up to 20 letters, digits and signs' },
    layout: [{ group: 'Drawbars', wide: true }], groupInfo: {}, note: 'You hear a preset after you store it and select it. Pipe and Farf presets have tabs: on or off.', ...presetPart, toSyx: presetMessages, fromSyx: (msgs) => things(msgs).things.find((t) => t.kind === 'preset')?.data ?? null, actions: [putBack],
    slots: {
      label: 'Presets', banks: P0.presetBanks, count: U.presets, slotLabel: (_b, i) => `${i + 1}`, name: (d) => nameOf(d, 2), scanNote: () => 'The sound does not change.', fetch: async (api, b, i) => { await ready(api); return readPreset(api, Number(b), i); }, scanBank: async (api, b, onName) => { await ready(api); for (const i of range(U.presets)) onName(i, nameOf(await readPreset(api, Number(b), i), 2)); },
      store: (b, i, _ctx, d) => presetMessages(placed(d, b, i)), storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, 'preset', b, i); return `Store "${nameOf(d, 2)}" in ${placeOf({ kind: 'preset', data: placed(d, b, i) })}? It replaces ${was ? `"${was}"` : 'that preset'}.`; }, stored: (api, b, i, d) => stored(api, presetMessages(placed(d, b, i))),
    },
  };

  // ---------------------------------------------------------------- the custom presets and the organ models
  /** A page for one kind of block. A change goes out at once; it is heard if the program uses the preset. */
  function customPage(kind, more) {
    const fx = kind === 'fx', organ = kind === 'organ', at = fx ? 2 : 1, where = (b, i) => (fx ? [Number(b), i] : [0, i]), into = (d, b, i) => { const o = u8(d); if (fx) { o[0] = Number(b); o[1] = i; } else o[0] = i; return o; };
    const base = {
      ...page, key: kind, label: TITLE[kind], navGroup: 'sounds', cols: 4, groupInfo: {}, name: (d) => (organ ? ORGANS[d[0]][2] : nameOf(d, at)), namesFrom: [kind], ...(organ ? {} : { setName: (d, t) => setName(d, t, at), nameField: { length: P0.NAME, get: (d) => nameOf(d, at), set: (d, t) => setName(d, t, at), help: 'Up to 20 letters, digits and signs', send: (d) => nameMessage[kind](d) } }),
      note: organ ? 'Changes play at once for all programs with this model. Store keeps them.' : 'Changes are heard if the program uses this preset: press Use it. Store keeps them.', fetch: async (api) => { await ready(api); const d = api.data; return readCustom(api, kind, fx ? d?.[0] ?? 0 : 0, d?.[at - 1] ?? 0); }, toSyx: custom[kind], fromSyx: (msgs) => things(msgs).things.find((t) => t.kind === kind)?.data ?? null,
      sendParam: (p, _v, d) => (p.ids ? p.ids.map((i) => one[kind](d, i)) : p.both ? [one[kind](d, p.i), one[kind](d, p.i + p.both)] : one[kind](d, p.i)), sendAll: { label: 'Send', memory: false, title: 'Send this preset. Store keeps it', build: (d) => custom[kind](d).slice(0, -1) },
      actions: [...(organ ? [] : [{ label: 'Use it', title: 'The current program uses this preset', sends: true, run: async (api) => { await ready(api); await sendAll(api, choose[kind](api.data)); return true; } }]), putBack],
      slots: {
        label: organ ? 'Models' : 'Custom presets', banks: fx ? FX_KINDS.map((t, i) => [i, t]) : [[0, TITLE[kind]]], count: organ ? 6 : 2, slotLabel: (_b, i) => (organ ? ORGANS[i][2] : C[i]), name: (d) => (organ ? ORGANS[d[0]][2] : nameOf(d, at)), scanNote: () => 'The sound does not change.', fetch: async (api, b, i) => { await ready(api); return readCustom(api, kind, ...where(b, i)); },
        scanBank: async (api, b, onName) => { await ready(api); if (organ) { ORGANS.slice(0, 6).forEach((o, i) => onName(i, o[2])); return; } const key = fx ? `fx${b}` : kind; await readNames(api, key); for (const i of [0, 1]) onName(i, unit.names[key]?.[i] ?? C[i]); },
        store: (b, i, _ctx, d) => custom[kind](into(d, b, i)), storeQuestion: (b, i, _ctx, d) => `Store it in ${placeOf({ kind, data: into(d, b, i) })}? This changes every program that uses it.`, stored: (api, b, i, d) => stored(api, custom[kind](into(d, b, i))),
      }, ...more,
    };
    return base;
  }
  const customs = [
    customPage('fx', { page: 'Custom effects', icon: '✦', size: P0.FX.size, init: () => P0.initFx(), params: P0.FX_PARAMS, layout: P0.FX_GROUPS.map((group) => ({ group })) }), customPage('rotary', { page: 'Custom rotary/amp', icon: '◎', size: P0.RO.size, init: () => P0.initRotary(), params: P0.ROTARY_PARAMS, layout: P0.ROTARY_GROUPS.map((group) => ({ group })) }),
    customPage('reverb', { page: 'Custom reverbs', icon: '≋', size: P0.RV.size, init: () => P0.initReverb(), params: P0.REVERB_PARAMS, layout: ['Reverb', 'Equalizer'].map((group) => ({ group })) }), customPage('vc', { page: 'Custom vibratos', icon: '∿', size: P0.VC.size, init: () => P0.initVc(), params: P0.VC_PARAMS, layout: ['Vibrato', 'Chorus', 'Tremolo'].map((group) => ({ group })) }),
    customPage('organ', { page: 'Tonewheel models', icon: '⚙', size: P0.OM.size, init: () => P0.initOrgan(), params: P0.ORGAN_PARAMS, layout: ['Key click', 'Click sound', 'Drawbar levels'].map((group) => ({ group })) }),
  ];

  // ---------------------------------------------------------------- the settings, the contacts
  const storeSettings = { label: 'Store', sends: true, title: 'Keep the settings after power off', run: async (api) => { await ready(api); if (!(await api.confirm('Store', `Store these settings in the ${NAME}? This replaces the stored ones.`, 'Store'))) return false; return told(api, await put(api, storeOf({ kind: 'settings', data: api.data })), 'Stored.'); } };
  const settings = {
    ...page, key: 'settings', page: 'Settings', navGroup: 'settings', icon: '☰', label: 'Settings', size: P0.SETTINGS_SIZE, init: P0.initSettings, params: setParams, cols: 4, name: () => '', sections: [{ key: 'sound', label: 'Sound and keys' }, { key: 'pedals', label: 'Pedals' }, { key: 'midi', label: 'MIDI' }, { key: 'unit', label: 'Unit' }], layout: P0.SETTINGS_GROUPS.flatMap(([, g]) => g).map((group) => ({ group })), groupInfo: {},
    note: 'Changes work at once. Store keeps them after power off.', fetch: async (api) => { await ready(api); return readSettings(api); }, receive: (raw, d) => { const m = parse(raw); if (m?.what === 'settings') return m.data; const i = m?.what === 'setting' ? P0.settingAt(m.n) : -1; if (!d || i < 0) return null; const o = u8(d); o[i] = m.v; return o; },
    sendParam: (p, v, d) => (p.n === 3 && v ? [setting(3, v), setting(5, d[5]), setting(9, d[9])] : setting(p.n, d[p.offset])), sendAll: { label: 'Send', memory: false, title: 'Send all settings: they work at once', build: settingMessages }, toSyx: (d) => [...settingMessages(d), KEEP_SETTINGS], fromSyx: (msgs) => things(msgs).things.find((t) => t.kind === 'settings')?.data ?? null, actions: [storeSettings, putBack],
  };
  const fill = (label, title, order) => ({ label, title, sends: true, run: async (api) => { const d = u8(range(2 * P0.KEYS).flatMap(() => order())); await ready(api); await sendAll(api, contactMessages(d).slice(0, -1)); api.setData?.(d); return true; } }), shuffled = () => { const a = range(9); for (let i = 8; i > 0; i--) { const k = Math.trunc(Math.random() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; };
  const contacts = {
    ...page, key: 'contacts', page: 'Contacts', navGroup: 'settings', icon: '⋮', label: 'Contacts', size: P0.CONTACT_SIZE, init: P0.initContacts, params: P0.CONTACT_PARAMS, cols: 4, name: () => '', sections: [{ key: 'upper', label: 'Upper' }, { key: 'lower', label: 'Lower' }], layout: [...new Set(P0.CONTACT_PARAMS.map((p) => p.group))].map((group) => ({ group })), groupInfo: {}, note: `The order in which the nine contacts of a key close. Heard with Order on Custom (Settings, Contacts). The ${NAME} cannot send this page: it starts with values of this editor.`,
    sendParam: (p, _v, d) => contactMessage(d, p.m, p.note), sendAll: { label: 'Send', memory: false, title: 'Send the order of all keys', build: (d) => contactMessages(d).slice(0, -1) }, toSyx: contactMessages, fromSyx: (msgs) => things(msgs).things.find((t) => t.kind === 'contacts')?.data ?? null,
    actions: [fill('All in order', 'Every key closes its contacts from 1 to 9', () => range(9)), fill('Random', 'Every key gets an order of its own', shuffled), { label: 'Store', sends: true, title: 'Keep the order after power off', run: async (api) => { await ready(api); if (!(await api.confirm('Store', `Store the contact order of all keys? The ${NAME} cannot tell its old order, so there is no backup.`, 'Store'))) return false; await sendAll(api, contactMessages(api.data)); api.toast('Sent and stored.', 'good', 3000); return true; } }],
  };

  // ---------------------------------------------------------------- simulator, files
  /** A unit for demo mode and the tests, by the rules of its program. */
  function simulate() {
    const demo = (i) => { const d = P0.initProgram(`Demo ${three(i)}`); byAt.get(P.model).set(d, i % ORGANS.length); d[P.rotary] = 2 + i % 14; d[P.fxKind] = i % 6; d[P.fx] = 2; return clean(d); }, st = { programs: range(PROGRAMS).map(demo), now: 0, open: false, keptSettings: null, contacts: P0.initContacts(), pending: 0 };
    st.edit = st.programs[0].slice(); st.settings = P0.initSettings(); st.presets = range(8).map((b) => range(9).map((n) => setName(P0.initPreset(b, n), `Demo ${n + 1}`, 2))); st.block = new Map(); st.kept = new Map(); const block = (of, k, c) => { const key = `${of}:${k}:${c}`; if (!st.block.has(key)) st.block.set(key, startOf({ of, k, c })); return st.block.get(key); };
    const str = (op, a, b, t) => msg(op, a, b, ...range(20).map((i) => t.charCodeAt(i) || 0)), dump = () => editMessage(st.edit, st.now), nameList = (op, a, key) => [...NAMES[key].map((t, i) => str(op, a, i, i < 2 ? nameOf(block(/^fx/.test(key) ? 'fx' : key, a, i), /^fx/.test(key) ? 2 : 1) : t)), msg(0, 0, op, 0, NAMES[key].length)];
    const bank = () => { const d = st.edit; return d[P.type] === 2 ? 2 + d[P.model] : d[P.type]; }, blockOut = (of, k, c) => { const d = block(of, k, c), isF = of === 'vc' || of === 'organ', op = { reverb: 0x1b, vc: 0x22, fx: 0x29, rotary: 0x30, organ: 0x34 }[of]; if (!isF) { const head = { reverb: P0.RV, fx: P0.FX, rotary: P0.RO }[of], n = head.bytes; return [msg(op, k, c, ...range(n).map((i) => d[head.head + i] ?? 0))]; } const B0 = of === 'vc' ? P0.VC : P0.OM; return [msg(op, 0, c, ...range(B0.n).flatMap((i) => Array.from(one[of]((() => { const o = u8(d); return o; })(), i)).slice(6, 11)))]; };
    return {
      state: st,
      handle(b) {
        const m = b[0] === 0xf0 ? parse(b) : null; if (!m) return []; if (m.what === 'open') { st.open = m.on; return m.on ? [msg(2, 4, 0x41, U.type, 1, 7, 0)] : []; } if (!st.open) return [];
        if (m.what === 'program') { st.edit = u8(m.data); return []; } if (m.what === 'setting') { const p = setParams.find((x) => x.n === m.n); if (m.n === 0x19) st.edit[P.thudTime] = m.v; else if (p && !useless(st.settings, p)) st.settings[p.offset] = m.v; return []; }
        if (m.what === 'live') {
          if (m.at === P.type) { st.pending = m.v; return []; } if (m.at === P.model) { const i = ORGANS.findIndex(([t, k]) => t === st.pending && k === m.v); if (i >= 0) byAt.get(P.model).set(st.edit, i); return []; } if (!P0.LIVE.has(m.at)) return []; if (m.at === P.pedal) { byAt.get(P.pedal).set(st.edit, m.v); return []; } st.edit[m.at] = m.v;
          if (m.at === P.fxKind || m.at === P.fx) { const k = st.edit[P.fxKind]; st.edit[P.fx] = clamp(st.edit[P.fx], 0, NAMES[`fx${k}`].length - 1); st.edit.set([30 + 5 * k, 40 + 3 * st.edit[P.fx], 0], P.amount); return [msg(9, 0, 0, 0, ...st.edit.slice(P.fxKind, P.fxKind + 5))]; } return [];
        }
        if (m.what === 'setBars') st.presets[bank() * 2 + m.m][m.n].set(m.data, P0.PB); if (m.what === 'setBarsName') setName(st.presets[bank() * 2 + m.m][m.n], String.fromCharCode(...m.chars), 2); if (m.what === 'contact') st.contacts.set(m.data, 9 * (m.m * P0.KEYS + m.key)); if (m.what === 'customName') setName(block(m.of, m.k, m.c), String.fromCharCode(...m.chars), m.of === 'fx' ? 2 : 1);
        if (m.what === 'one') { const d = block(m.of, m.k ?? 0, m.c); if (m.of === 'vc' || m.of === 'organ') P0.putReal(m.of === 'vc' ? P0.VC : P0.OM, d, m.i, m.v); else d[{ reverb: P0.RV, fx: P0.FX, rotary: P0.RO }[m.of].head + m.i] = m.v; }
        if (m.what === 'store') { if (m.kind === 'program') { st.programs[m.n] = st.edit.slice(); st.now = m.n; } else if (m.kind === 'settings') st.keptSettings = st.settings.slice(); else st.kept.set(`${m.kind}:${m.k ?? 0}:${m.m ?? ''}${m.c ?? ''}:${m.n ?? ''}`, true); }
        if (m.what !== 'ask') return []; const [x, y, z] = [m.a, m.b, b[7]];
        if (m.op === 0x0c) { if (m.load) { st.now = y; st.edit = st.programs[y].slice(); } return [...(m.load ? [live(P.upper, st.edit[P.upper])] : []), dump()]; } if (m.op === 0x0d) return [str(0x0d, 0, y, nameOf(z ? st.programs[y] : st.edit))]; if (m.op === 0x10) return [msg(0x10, 0, 0, ...st.settings)];
        if (m.op === 0x12) return [msg(0x12, z, x | y << 2, ...st.presets[z * 2 + x][y].slice(P0.PB))]; if (m.op === 0x15) return [str(0x15, z, x | y << 2, nameOf(st.presets[z * 2 + x][y], 2))]; if (m.op === 0x27) return nameList(0x27, x, `fx${x}`); if (m.op === 0x19 || m.op === 0x20 || m.op === 0x2e) return nameList(m.op, 0, { 0x19: 'reverb', 0x20: 'vc', 0x2e: 'rotary' }[m.op]);
        return blockOut({ 0x1b: 'reverb', 0x22: 'vc', 0x29: 'fx', 0x30: 'rotary', 0x34: 'organ' }[m.op], x, y);
      },
    };
  }
  const LABEL = (t) => (t.kind === 'program' ? (t.stored ? `Program ${three(t.n)}` : 'Current program') : placeOf(t).replace(/^the /, '').replace(/^./, (c) => c.toUpperCase()));
  function libraryItems(msgs) {
    const r = things(msgs), out = r.things.filter(whole).map((t) => ({ key: t.id, label: LABEL(t), name: t.kind === 'program' ? nameOf(t.data) : t.kind === 'preset' ? nameOf(t.data, 2) : '', object: t.kind, data: t.kind === 'settings' ? t.data.map((v) => v & 127) : t.data, msgs: storeOf(t) }));
    r.rest.forEach((raw, i) => out.push({ key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [u8(raw)] })); return out;
  }
  const sendQuestion = (msgs) => { const l = wanted(msgs); return l.length ? { title: 'Store', ok: 'Send', text: `This replaces ${count(l)} in the ${NAME}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
  /** Only whole things go out, each once, to an open unit. Drawbar presets first: they go in through the organ that plays. Settings after the programs: they can hold back parts of a program. */
  function tidySend(msgs) { const r = things(msgs), rest = r.rest.filter((m) => !refused(m)), rank = (t) => (t.kind === 'preset' ? 0 : t.kind === 'settings' ? 2 : t.id === 'program:edit' ? 3 : 1), l = r.things.filter(whole).sort((a, b) => rank(a) - rank(b)); return l.length ? [OPEN, ...rest, ...l.flatMap(storeOf)] : [...msgs.filter((m) => parse(m) && !refused(m)), ...rest]; }
  const completeDump = (g) => startTransfer(g, {
    title: 'Complete dump', text: `All ${PROGRAMS} programs, the drawbar presets, the custom presets, the tonewheel models and the settings. The sound changes while the programs are read, then it is put back.${U.nine ? ' The unit cannot send its custom contact order.' : ''}`, direction: 'read', exclusive: false, hold: false, done: (t) => `${NAME} read (${t}): everything is in the Branch Library.`,
    run: async (io) => {
      const api = { g, ctx: g.ctx }, stamp = new Date().toLocaleString(); let bytes = 0; const total = PROGRAMS + 8 * U.presets + 24, step = (() => { let n = 0; return (t) => io.progress(++n, total, t); })(), save = async (name, out, notes) => { await keep(g, `${name} ${stamp}`, out, notes); bytes += flat(out).length; io.tally?.(bytes); }; await ready(api);
      const progs = []; await apart(api, async () => { for (const i of range(PROGRAMS)) { const d = await load(api, i); g.setSlotName?.('program', 0, i, nameOf(d)); progs.push(...programMessages(i, d)); step('Programs'); } }); await save('Programs 001-128', progs, 'all programs. Send it to put them back.');
      for (const set of range(4)) { const out = []; for (const b of [set * 2, set * 2 + 1]) for (const i of range(U.presets)) { const d = await readPreset(api, b, i); g.setSlotName?.('preset', b, i, nameOf(d, 2)); out.push(...presetMessages(d)); step('Drawbar presets'); } await save(`${BARSETS[set]} presets`, out, 'drawbar presets. Send it to put them back.'); }
      const own = []; for (const [kind, k, c] of [...range(6).flatMap((k) => [['fx', k, 0], ['fx', k, 1]]), ...['rotary', 'reverb', 'vc'].flatMap((x) => [[x, 0, 0], [x, 0, 1]]), ...range(6).map((m) => ['organ', 0, m])]) { own.push(...custom[kind](await readCustom(api, kind, k, c))); step('Custom presets'); } await save('Custom presets and models', own, 'the custom presets and the tonewheel models. Send it to put them back.');
      await save('Settings', settings.toSyx(await readSettings(api)), 'the settings. Send it to put them back.'); io.progress(1, 1, 'Saved'); return bytes;
    },
  });

  const def = {
    unitSetup: [
      { name: 'Connection', value: 'USB TO HOST, second port', where: 'On the back. Choose the second USB port here.', need: 'the editor.', required: true, more: `The ${NAME} has two USB ports. The first carries notes, the second this editor (Windows: MIDIIN2, MIDIOUT2). The MIDI sockets do not carry it.` },
    ],
    coverage: `Edits a whole program of the ${NAME} live, both ways. Reads and stores the 128 programs, ${8 * U.presets} drawbar presets, the custom effects, rotary speakers, amplifiers, reverbs and vibratos, the tonewheel models${U.nine ? ', the contact order of each key' : ''} and all general settings.`,
    sysex: { manufacturer: 0x31, model: 0x1e }, deviceId: false, channel: false, identity: (raw) => raw?.length === 15 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x31 && raw[6] === 0x1e && raw[7] === 0x41 && raw[8] === U.type, probe: { bytes: () => OPEN, match: (raw) => { const m = parse(raw); return m?.what === 'hello' && m.type === U.type; } }, sds: false, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe,
    recognise: (raw) => { const m = parse(raw); return !!m && m.what !== 'other'; }, isOwn: isOurs, isRequest: (raw) => ['ask', 'open'].includes(parse(raw)?.what), neverSend: refused, skipOnSend: refused, tidySend, sendQuestion, beforeWrite, afterSend,
    completeDump, completeDumpTitle: 'Read everything that the unit can send and save it in the Branch Library', simulate, libraryItems, objects: [program, preset, ...customs, settings, ...(U.nine ? [contacts] : [])],
    midiNotes: [
      'The editor messages are on the second USB port only: SysEx F0 31 1E <command> <4 or more data> F7. 01 00 00 00 7F opens the unit; its answer 02 tells the model and the version.', '0A 00 <number> 00 <value> is one setting of the current program, in both directions. 0B 00 <program> <136 bytes> is the whole program; it goes to the edit buffer.',
      '0C 00 <program> 00 01 loads a program and sends it, 0C 00 00 00 00 sends the current one. 0E 00 <program> stores the current one.', '0F 00 <number> 00 <value> is a general setting; 10 asks for all of them, 11 stores them.', '12 to 17 are the drawbar presets. They are written into the set of the organ that plays.', '18 to 36 and 3A to 3D are the custom presets and the tonewheel models. 41 and 42 are the contact orders.',
      'Notes, controllers and program changes are on the first USB port and the MIDI sockets, on the channels of the Settings page.', 'The editor never sends the commands that move files, reset the unit or write its program.',
    ],
  };
  Object.defineProperty(def, 'inner', { enumerable: false, value: { unit, params, setParams, customs, putBack, storeSettings, beforeWrite, afterSend, readThing, storeOf, hear, U } }); return def;
}
