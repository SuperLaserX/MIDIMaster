// Kawai MP7, MP7SE, MP11 and MP11SE stage pianos (docs/devices/kawai-mp7.md): the definition they share. Read from their operating systems
// (MP7 and MP11 1.16, SE models 1.06) and checked by running them (tools/kawai/mp7_machine.mjs, tests/kawai-mp7*.test.js), not on hardware.
//
// Every setting of the setup that plays has a message. No message stores a setup: STORE on the unit does, or a file on a USB memory.
// The SE models answer when they are asked in the way Kawai's own software does; the MP7 and MP11 answer nothing.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import * as D from './kawai-mp7-data.js';
import * as P from './kawai-mp7-params.js';
import * as M from './kawai-mp7-protocol.js';
import * as S from './kawai-mp7-system.js';
import { setupToCommon, setupFromCommon } from './kawai-mp7-translate.js';

const { upTo } = M, chan = (ctx) => (ctx?.channel ?? 0) & 15, u8 = (d) => Uint8Array.from(d), nowhere = {}, states = new WeakMap();
/** What came from the unit or a file: bank (every setup of a file), mark (the unit chose another sound or setup), reading. */
const stateOf = (ctx) => { const k = ctx?.data ?? nowhere; if (!states.has(k)) states.set(k, { bank: null, mark: false, reading: false, quiet: 0 }); return states.get(k); };
const hush = (ctx) => { stateOf(ctx).quiet = Date.now() + 3000; };
const pick = (api, accept) => (api.pickFiles ?? pickFiles)(accept, false), save = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name), fileName = (s) => String(s).replace(/[^A-Za-z0-9 _+-]/g, '_').trim() || 'setup';

export function makeDef(kind) {
  const K = P.KINDS[kind], { name: NAME, seven, se } = K, COUNT = M.COUNT(kind), params = P.setupParams(kind), family = (d) => (p) => P.familyOf(kind, d, p), ID = `kawai-${kind}`;
  /** The bytes a parameter writes; several have more than one. */
  const bytesOf = (p) => { const at = p.offset, rel = p.key.replace(/^[pz]\d\./, ''); if (p.section === 'all') return p.key === 'tempo' ? [0x44, 0x45] : p.key === 'rhythm' ? [0x3f, 0x40] : p.key === 'transpose' ? [0x3e, 0x3d] : [at]; return rel === 'tone' ? [at - 1, at] : [at]; };
  const zoneOf = (p) => Number(p.key[1]) - 1, sent = params.filter((p) => !p.fileOnly && !p.key.endsWith('.mode') && !(seven && /^p\d\.on$/.test(p.key)));
  const ORDER = [...new Set(sent.flatMap(bytesOf))]; { // the sounds first, as each brings its own settings; the transpose switch last, as the transposition turns it on
    const first = (x) => (x === 0x3d ? 2 : upTo(K.parts.length).some((p) => x - P.INT(kind, p) === 2 || x - P.INT(kind, p) === 3) ? 0 : 1); ORDER.sort((a, b) => first(a) - first(b) || a - b);
  }
  const modeMessage = (d, z, ch) => [0xf0, M.MAKER, ch, 0x10, 0, K.id, 0x58, 7, z, d[0x11 + z], 0xf7];
  /** The switch of an MP7 zone, whichever of its two halves plays. */
  const switchMessage = (d, z, ch) => { const ext = d[0x11 + z] === 2 && !se, at = ext ? P.EXT(kind, z) : P.INT(kind, z), v = d[0x15 + z]; return se ? [0xf0, M.MAKER, ch, 0x10, 0, K.id, 0x55, 6, z, v, 0xf7] : [0xf0, M.MAKER, ch, 0x10, 0, K.id, 0x40, at >> 7, at & 127, 1, v, 0xf7]; };
  function messages(d, bytes, ch) {
    const out = [], seen = new Set(), add = (m) => { const k = m.join(); if (!seen.has(k)) { seen.add(k); out.push(m); } };
    for (const at of bytes) for (const m of M.forByte(kind, d, at, ch, family(d))) add(m); return out;
  }
  const zones = (d, ch) => (seven ? upTo(4).flatMap((z) => [...(se ? [modeMessage(d, z, ch)] : []), switchMessage(d, z, ch)]) : []);
  /** A zone that is on MIDI OUT passes over what its knobs do inside: all are internal first. */
  const all = (d, ch) => { const inside = u8(d); for (const z of upTo(4)) if (d[0x11 + z] === 2) inside[0x11 + z] = 1; return [...(se && seven ? upTo(4).map((z) => modeMessage(inside, z, ch)) : []), ...messages(d, ORDER, ch), ...zones(d, ch)]; };
  const whole = (d, ctx) => { hush(ctx); stateOf(ctx).mark = false; return Object.assign(all(d, chan(ctx)), { sendKey: 'setup:all' }); };
  function one(p, d, ctx) {
    const ch = chan(ctx), key = p.key.slice(3), z = zoneOf(p); if (p.section !== 'all') {
      if (seven && /^p/.test(p.key) && (key === 'on' || key === 'mode')) return se ? [modeMessage(d, z, ch), switchMessage(d, z, ch), ...(d[0x11 + z] === 2 ? [] : messages(d, upTo(8).map((i) => P.INT(kind, z) + 0x82 + i), ch))] : [switchMessage(d, z, ch)];
      // a sound brings its own settings: those of this page follow it
      if (key === 'tone') { hush(ctx); const a = P.INT(kind, z), all = messages(d, ORDER.filter((x) => x >= a + 1 && x < a + K.step), ch), first = messages(d, [a + 2], ch); return Object.assign([...first, ...all.filter((m) => m.join() !== first[0].join())], { sendKey: `tone${z}` }); }
      if (key === 'ampType') { const amp = params.filter((x) => x.group === p.group && x.section === p.section && x.key !== p.key).map((x) => x.offset); hush(ctx); return Object.assign(messages(d, [p.offset, ...amp], ch), { sendKey: `${p.key}all` }); } // the unit takes the amp's own values: those of this page follow
      if (/^fx2?\.(cat|type)$/.test(key)) { const at = P.INT(kind, z) + (key.startsWith('fx2') ? 0x3d : 0x30); return Object.assign(messages(d, upTo(12).map((i) => at + i), ch), { sendKey: `${p.key.slice(0, 6)}all` }); }
    }
    if (p.key === 'reverbType') return Object.assign(messages(d, [0x24, 0x25, 0x26], ch), { sendKey: 'reverball' }); // the unit takes the type's own time and pre-delay: those of this page follow
    return p.fileOnly ? [] : messages(d, bytesOf(p), ch);
  }

  // ---------------------------------------------------------------- reading an SE model
  /** The unit needs a moment (over 1 ms, 5 are enough) after the last thanks, or it passes over the next question. */
  const pause = (api, ms) => (api.wait ? api.wait(ms) : new Promise((r) => setTimeout(r, ms)));
  /** Asks and gathers what comes until the unit says it was all; each part must be acknowledged. A setting that no section has with its sound
   *  is not answered at all: only the first question of a reading tells whether the unit is there. */
  function ask(api, [cc, ss], first) {
    const { g } = api, tr = g.transport, ch = chan(g.ctx); if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    return new Promise((resolve, reject) => {
      const got = []; let timer, off; const end = (f) => { clearTimeout(timer); off?.(); f(); }, wait = () => { clearTimeout(timer); timer = setTimeout(() => end(() => (first ? reject(new Error(`The ${NAME} does not answer. Check both MIDI cables, and that SYSTEM, MIDI, System Channel is the channel chosen here.`)) : resolve(got))), (first ? 2500 : 500) * (api.slow ?? 1)); };
      off = tr.on('sysex', (raw) => { const m = Array.from(raw); if (!M.isOwn(kind, m) || m[6] !== cc || m[7] !== ss || (m[3] !== 0x10 && m[3] !== 3)) return; g.client.send(u8(M.thanks(ch, m))); if (m[3] === 3) end(() => pause(api, 20).then(() => resolve(got))); else { got.push(m); wait(); } });
      wait(); g.client.send(u8(M.askFor(ch, cc, ss, 0x7f))).catch((e) => end(() => reject(e)));
    });
  }
  async function linked(api, run) { const s = stateOf(api.ctx), ch = chan(api.ctx), send = (m) => api.g.client.send(u8(m)); hush(api.ctx); s.reading = true; try { await send(M.openLink(ch)); return await run(send, ch); } finally { s.reading = false; hush(api.ctx); await send(M.closeLink(ch)).catch(() => {}); } }
  const ZONE_ONLY = new Set([0x5802, 0x580b, 0x580f, 0x580e, 0x580d]);
  function readSetup(api, had) {
    return linked(api, async (send, ch) => {
      const d = had ? u8(had) : P.initSetup(kind), take = async (q) => { for (const m of await ask(api, q)) { const c = M.changesOf(kind, m); if (c) M.put(d, c); } }, questions = M.questionsOf(kind, ORDER).filter(([c, s]) => !(seven && c === 0x55 && s === 6));
      if (!seven) { await ask(api, [0x51, 0x10], true); for (const q of questions) await take(q); }
      else {
        // a zone answers only for the half that plays: the internal sounds first, then the MIDI OUT zones, then everything as it was
        const mode = [1, 1, 1, 1], on = [0, 0, 0, 0]; for (const m of await ask(api, [0x58, 7], true)) if (m[8] < 4) mode[m[8]] = m[9]; for (const m of await ask(api, [0x55, 6])) on[m[8] & 3] = m[9]; const set = async (l) => { for (const z of upTo(4)) await send([0xf0, M.MAKER, ch, 0x10, 0, K.id, 0x58, 7, z, l[z], 0xf7]); };
        try { await set([1, 1, 1, 1]); for (const q of questions) if (!ZONE_ONLY.has((q[0] << 8) | q[1])) await take(q); await set([2, 2, 2, 2]); for (const q of questions) if (!SECTION_ONLY.has((q[0] << 8) | q[1])) await take(q); }
        finally { await set(mode); for (const z of upTo(4)) { d[0x11 + z] = mode[z]; d[0x15 + z] = on[z]; P.follow(kind, d, z); await send(switchMessage(d, z, ch)); } }
      }
      stateOf(api.ctx).mark = false; return d;
    });
  }
  const SECTION_ONLY = new Set(); if (se) { const by = new Map(); for (const x of M.messagesOf(kind)) { const n = (x.cc << 8) | x.ss; by.set(n, (by.get(n) ?? false) || (x.pp >= K.parts.length && x.pp < K.parts.length + 4)); } for (const [n, zone] of by) if (!zone) SECTION_ONLY.add(n); }
  const readSystem = (api) => linked(api, async () => { const d = S.initSystem(kind); await ask(api, [0x51, 0x10], true); for (const n of new Set(S.systemOf(kind).map((p) => (p.cc << 8) | p.ss))) for (const m of await ask(api, [n >> 8, n & 255])) for (const [at, v] of S.systemChanges(kind, m) ?? []) d[at] = v; return d; });

  // ---------------------------------------------------------------- files
  const FILES = `.km6,.km3,.km4`;
  async function openFile(api) {
    const [f] = await pick(api, FILES) ?? []; if (!f) return; const b = u8(new Uint8Array(await f.arrayBuffer())), l = M.setupsIn(kind, b), of = M.fileOf(b);
    if (!l) throw new Error(of && of.kind !== kind ? `${f.name} is a file of the ${P.KINDS[of.kind].name}.` : `${f.name} holds no setups of the ${NAME}. Files of setups end in .KM6 (one), .KM3 (all) or .KM4 (backup).`);
    if (l.length === 1) { api.g.setObjectData('setup', l[0]); return; } stateOf(api.ctx).bank = l; for (const k of ['names', 'object']) api.g.emit?.(k, 'setup'); api.toast?.(`${l.length} setups opened. Choose one in the list.`, 'good', 4000);
  }
  async function saveAll(api) { const { bank } = stateOf(api.ctx); if (!bank) throw new Error('Open a file with all setups first (.KM3 or .KM4).'); save(api, M.allFile(kind, bank), 'AllSetup-000.km3'); }
  const placeName = (i) => (seven ? `${(i >> 5) + 1}-${((i >> 2) & 7) + 1}-${'ABCD'[i & 3]}` : `${String.fromCharCode(65 + (i >> 3))}-${(i & 7) + 1}`), BANKS = seven ? upTo(8).map((b) => [b, `Bank ${b + 1}`]) : upTo(26).map((b) => [b, `Bank ${String.fromCharCode(65 + b)}`]), PER = COUNT / BANKS.length;
  const recall = (b, i, ctx) => { const n = Number(b) * PER + i, ch = chan(ctx); stateOf(ctx).mark = true; hush(ctx); return seven ? [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, 2 + (n >> 7)], [0xc0 | ch, n & 127]] : [[0xb0 | ch, 0, 1], [0xb0 | ch, 32, n >> 3], [0xc0 | ch, n & 7]]; };
  const slots = {
    label: 'Setups', banks: BANKS, count: PER, slotLabel: (b, i) => placeName(Number(b) * PER + i), name: P.nameOf, scannable: () => false, writable: (_b, ctx) => !!stateOf(ctx).bank, names: (b, ctx) => { const { bank } = stateOf(ctx); return bank ? bank.slice(Number(b) * PER, (Number(b) + 1) * PER).map(P.nameOf) : null; }, recall,
    cannotRead: (_b, _i, ctx) => (se || stateOf(ctx).bank ? null : 'Open a file with all setups first (.KM3 or .KM4)'),
    fetch: async (api, b, i) => { const { bank } = stateOf(api.ctx), n = Number(b) * PER + i; for (const m of recall(b, i, api.ctx)) api.send(m); if (bank) { stateOf(api.ctx).mark = false; return u8(bank[n]); } if (!se) throw new Error('Open a file with all setups first (.KM3 or .KM4).'); await pause(api, 400); return P.putName(await readSetup(api), `Setup ${placeName(n)}`); },
    store: (b, i, ctx, d) => { const { bank } = stateOf(ctx); if (!bank) throw new Error('Open a file with all setups first (.KM3 or .KM4).'); bank[Number(b) * PER + i] = u8(d); return []; },
    storeQuestion: (b, i, ctx) => { const n = Number(b) * PER + i, was = stateOf(ctx).bank?.[n]; return `Replace setup ${placeName(n)}${was ? ` (${P.nameOf(was)})` : ''} in the opened file? The unit is not changed. "Save all setups" writes the file.`; },
    note: `No MIDI message stores a setup. Press STORE on the ${NAME}, or open its file of all setups here, put setups into it and load it on the unit again.`,
  };

  // ---------------------------------------------------------------- the pages
  const nameField = { length: P.NAME, allow: (c) => c >= 32 && c < 127, get: P.nameOf, set: P.putName, help: 'Up to 14 characters. The name goes with a file only: on the unit, STORE asks for it' };
  const setup = {
    key: 'setup', page: 'Setup', navGroup: 'sounds', icon: '♪', label: 'Setup', size: K.size, init: () => P.initSetup(kind), params, sections: P.sectionsOf(kind), cols: 3, name: P.nameOf, nameField, category: () => 'keyboards',
    groupInfo: { 'Amplitude envelope': { envelope: false, note: 'More or less than the sound has.' }, 'Filter envelope': { envelope: false, note: 'More or less than the sound has.' }, Drawbars: { note: `The stops of the tone wheel organs (T.Wheel sounds).${kind === 'mp7' ? ' Over MIDI the MP7 takes only the last one; the others go by file.' : ''}` }, 'Piano': { note: 'For piano sounds.' }, ...(se ? {} : { 'Metronome': { note: `The ${NAME} takes these from a file only, not over MIDI.` }, 'Pedals: MIDI OUT': { note: seven ? 'The MP7 takes these from a file only, not over MIDI.' : 'Over MIDI the MP11 takes controllers up to CC 17; higher ones go by file.' } }) },
    ...(se ? { fetchOnOpen: false, fetch: (api) => readSetup(api, api.data) } : {}),
    receive: (raw, d, ctx) => {
      const m = Array.from(raw), s = stateOf(ctx); if (!d || s.reading || !M.isOwn(kind, m) || m[3] !== 0x10) return null;
      if ((se && m[6] === 0x51 && (m[7] === 5 || m[7] === 4)) || (!se && m[6] === 0x40 && m[7] === 0 && (m[8] === 0x19 || m[8] === 0x49))) { if (Date.now() > s.quiet) s.mark = true; return null; }
      let c = M.changesOf(kind, m), z = -1; if (se && seven && m[6] === 0x58 && m[7] === 7 && m[8] < 4) { z = m[8]; c = [[0x11 + z, m[9]]]; } if (!c) return null; const o = M.put(u8(d), c);
      if (seven) { for (const i of upTo(4)) if (c.some(([a]) => a === P.INT(kind, i) || a === P.EXT(kind, i))) { o[0x15 + i] = c[0][1]; z = i; } if (z >= 0) P.follow(kind, o, z); }
      if (upTo(K.parts.length).some((p) => c.some(([a]) => a === P.INT(kind, p) + 3)) && o.some((v, i) => v !== d[i]) && Date.now() > s.quiet) s.mark = true;
      return o.some((v, i) => v !== d[i]) ? o : null;
    },
    badge: (g) => (stateOf(g.ctx).mark ? { text: se ? 'Read again' : 'Not the same', kind: 'warn', title: se ? 'Another sound or setup was chosen on the unit. Get from device reads it.' : `Another sound or setup was chosen on the ${NAME}, and it cannot be read over MIDI. Send makes it play what this page shows.` } : null),
    sendParam: (p, _v, d, ctx) => one(p, d, ctx), sendAll: { label: 'Send', memory: false, title: `To the setup that plays. Press STORE on the ${NAME} to keep it`, build: whole },
    note: `What plays now: changes are heard at once. To keep them, press STORE on the ${NAME}.${se ? '' : ` The ${NAME} cannot be read over MIDI: open its files here.`}`,
    actions: [
      { label: 'Open file', sends: false, title: 'A setup (.KM6), all setups (.KM3) or a backup (.KM4) from the USB memory', run: openFile },
      { label: 'Save file', sends: false, title: `This setup as a .KM6 file: on the ${NAME}, USB, Load, One Setup`, run: async (api) => save(api, M.setupFile(kind, P.refresh(kind, u8(api.data))), `${fileName(P.nameOf(api.data))}.km6`) },
      { label: 'Save all setups', sends: false, title: 'The opened file with the setups you put into it, as a .KM3 file', run: saveAll }, { label: 'Init', title: 'One piano, everything else plain', run: async (api) => api.setData(P.initSetup(kind)) },
      ...(se ? [{ label: "Load the sound's settings", title: 'The settings the unit keeps with the sound of a section replace those here', run: ownSettings }] : []),
    ],
    toSyx: (d, ctx) => all(d, chan(ctx)), fromSyx: (msgs) => { const l = msgs.map((m) => (M.isOwn(kind, m) ? M.changesOf(kind, m) : null)).filter(Boolean); if (l.length < 20) return null; const d = P.initSetup(kind); for (const c of l) M.put(d, c); if (seven) for (const z of upTo(4)) { const m = msgs.filter((x) => se && x[6] === 0x58 && x[7] === 7 && x[8] === z).pop(); if (m) d[0x11 + z] = m[9]; d[0x15 + z] = d[P.INT(kind, z)] | d[P.EXT(kind, z)]; if (!se && d[P.EXT(kind, z)] && !d[P.INT(kind, z)]) d[0x11 + z] = 2; P.follow(kind, d, z); } return d; },
    slots, toCommon: setupToCommon(kind), fromCommon: setupFromCommon(kind),
  };
  async function ownSettings(api) {
    const r = await api.form("Load the sound's settings", [{ key: 'p', label: 'Section', type: 'select', value: '0', options: K.parts.map((n, i) => ({ value: String(i), label: `${n}: ${P.toneLabel(kind, P.toneOf(kind, api.data, i))}` })) }], 'Load'); if (!r) return;
    const p = Number(r.p), d = u8(api.data), a = P.INT(kind, p); await api.send(messages(d, [a + 2], chan(api.ctx))[0]); await pause(api, 300); const got = await readSetup(api, d); d.set(got.subarray(a, a + K.step), a); if (seven) P.follow(kind, d, p); api.g.setObjectData('setup', d, { fromUnit: true });
  }
  const system = se && {
    key: 'system', page: 'System', navGroup: 'unit', icon: '⚙', label: 'System', size: S.systemOf(kind).length, init: () => S.initSystem(kind), params: S.systemOf(kind), cols: 3, mainlib: false, generator: false,
    fetch: readSystem, receive: (raw, d, ctx) => { const m = Array.from(raw); if (!d || stateOf(ctx).reading || !M.isOwn(kind, m)) return null; const c = S.systemChanges(kind, m); if (!c || c.every(([at, v]) => d[at] === v)) return null; const o = u8(d); for (const [at, v] of c) o[at] = v; return o; },
    sendParam: (p, _v, d, ctx) => [S.systemMessage(kind, p, d, chan(ctx))], sendAll: { label: 'Send system', memory: true, title: 'Every setting of this page. The unit keeps them', build: (d, ctx) => S.systemOf(kind).filter((p, i, l) => !p.route || l.findIndex((q) => q.route) === i).map((p) => S.systemMessage(kind, p, d, chan(ctx))) },
    note: 'The unit keeps these by itself, for all setups. With another system channel, choose the same channel here afterwards.', toSyx: (d, ctx) => S.systemOf(kind).map((p) => S.systemMessage(kind, p, d, chan(ctx))), fromSyx: (msgs) => { const d = S.initSystem(kind); let n = 0; for (const m of msgs) for (const [at, v] of (M.isOwn(kind, m) && S.systemChanges(kind, m)) || []) { d[at] = v; n++; } return n > 20 ? d : null; },
  };

  // ---------------------------------------------------------------- demo unit
  function simulate() {
    const make = (name, edit) => { const d = P.putName(P.initSetup(kind), name); edit?.(d); return d; }, tone = (d, p, i) => { const n = D.numberOf(kind, i); d.set([n >> 7, n & 127], P.INT(kind, p) + 2); }, turn = (d, p) => { if (seven) { d[0x11 + p] = 1; d[0x15 + p] = 1; P.follow(kind, d, p); } else d[P.INT(kind, p)] = 1; };
    const own = [make('Demo Piano'), make('Demo Layer', (d) => { turn(d, 1); tone(d, 1, seven ? 32 : 12); d[P.INT(kind, 1) + 0x92] = 70; })], mem = upTo(COUNT).map((i) => own[i] ?? make(`Demo ${placeName(i)}`, (d) => tone(d, 0, seven ? i : i % 12))), sys = S.initSystem(kind), st = { now: u8(mem[0]), sys, bank: [0, 0], link: false };
    const answer = (cc, ss) => {
      const head = [0xf0, M.MAKER, 0x7f, 0x10, 0, K.id], out = []; if (seven && cc === 0x58 && ss === 7) for (const z of upTo(4)) out.push([...head, cc, ss, z, st.now[0x11 + z], 0xf7]); else if (seven && cc === 0x55 && ss === 6) for (const z of upTo(4)) out.push([...head, cc, ss, st.now[0x11 + z] === 2 ? z + 4 : z, st.now[0x15 + z], 0xf7]);
      else { for (const x of M.messagesOf(kind)) if (x.cc === cc && x.ss === ss && (!x.family || x.family.includes(P.familyOf(kind, st.now, x.pp))) && (!seven || x.pp > 7 || (x.pp < 4 ? st.now[0x11 + x.pp] !== 2 : st.now[0x11 + x.pp - 4] === 2))) { const m = M.seMessage(kind, x, st.now, 0); m[2] = 0x7f; out.push(m); } for (const p of S.systemOf(kind)) if (p.cc === cc && p.ss === ss) { const m = S.systemMessage(kind, p, st.sys, 0); m[2] = 0x7f; out.push(m); } }
      return [...out, [0xf0, M.MAKER, 0x7f, 3, 0, K.id, cc, ss, 0x7f, 0xf7]];
    };
    return {
      st, mem, handle(raw) {
        const m = Array.from(raw), h = m[0] & 0xf0; if (h === 0xb0) { if (m[1] === 0) st.bank[0] = m[2]; if (m[1] === 32) st.bank[1] = m[2]; return []; }
        if (h === 0xc0) { const n = seven ? (st.bank[0] === 0 && st.bank[1] > 1 ? (st.bank[1] - 2) * 128 + m[1] : -1) : st.bank[0] === 1 ? st.bank[1] * 8 + m[1] : -1; if (mem[n]) st.now = u8(mem[n]); return []; }
        if (m[0] !== 0xf0 || m[1] !== M.MAKER) return null; if (m[4] === 8 && m[5] === 2) { if (!se) return null; if (m[3] === 0x31) st.link = m[6] === 2; return m[3] === 2 && st.link ? answer(m[6], m[7]) : []; }
        if (!M.isOwn(kind, m)) return null; if (se && seven && m[6] === 0x58 && m[7] === 7) { st.now[0x11 + m[8]] = m[9]; P.follow(kind, st.now, m[8]); return []; }
        for (const [at, v] of se ? S.systemChanges(kind, m) ?? [] : []) st.sys[at] = v; const c = M.changesOf(kind, m); if (c) { M.put(st.now, c); if (seven) for (const z of upTo(4)) if (c.some(([a]) => a === P.INT(kind, z) || a === P.EXT(kind, z))) { st.now[0x15 + z] = c[0][1]; P.follow(kind, st.now, z); } } return [];
      },
    };
  }

  // ---------------------------------------------------------------- the definition
  const describe = (raw) => { if (!M.isOwn(kind, raw)) return raw[1] === M.MAKER && raw[4] === 8 && raw[5] === 2 ? 'Question to the unit, or its answer' : null; const c = M.changesOf(kind, raw); if (!c) return 'Setting'; const p = params.find((x) => bytesOf(x).includes(c[0][0])); return p ? `${P.sectionsOf(kind).find((s) => s.key === p.section).label}: ${p.group === p.label ? '' : `${p.group}, `}${p.label.toLowerCase()}` : 'Setting'; };
  /** A saved file of messages: only settings of this model, on the channel chosen here. */
  const tidySend = (msgs, ctx) => msgs.map((m) => { if (!M.isOwn(kind, m)) return m; const o = Array.from(m); o[2] = chan(ctx); return o; });
  const skipOnSend = (raw) => (raw[0] !== 0xf0 || raw[1] !== M.MAKER ? null : M.isOwn(kind, raw) && raw[3] === 0x10 ? null : `not a setting of the ${NAME}`);
  const readFile = (name, bytes) => { const b = u8(bytes), l = M.setupsIn(kind, b); return l ? l.map((data, i) => ({ object: 'setup', name: P.nameOf(data) || `${name} ${i + 1}`, data })) : null; };
  return {
    coverage: `Edits the setup that plays, live: ${K.parts.length} sections with every sound, effect, pedal, knob and key range, and four MIDI OUT zones. ${se ? 'Reads and sets the SYSTEM menu too. Reading works as with Kawai\'s own software.' : `The ${NAME} answers no question: setups come from its USB files.`} Opens and saves setups as .KM6 and .KM3 files.${kind === 'mp7' ? ' The MP7 takes most settings of its MIDI OUT zones from a file only.' : ''} Checked with its operating system in an emulator, not on hardware.`,
    sysex: { manufacturer: [M.MAKER], deviceIdDefault: 0 }, deviceId: false, identity: false, minGap: 0,
    unitSetup: [
      { name: 'System Channel', value: 'The MIDI channel chosen here', where: 'SYSTEM, MIDI.', need: 'choosing setups and sounds from here.', required: true }, { name: 'Receive Mode', value: 'Panel', where: 'SYSTEM, MIDI.', need: 'choosing setups from here.' },
      { name: se ? 'Edit System Exclusive' : 'Transmit System Exclusive', value: 'On', where: 'EDIT of a MIDI OUT zone, Transmit.', need: 'seeing here what you change on the panel.' },
    ],
    isOwn: (raw) => M.isOwn(kind, raw), isRequest: (raw) => raw[0] === 0xf0 && raw[1] === M.MAKER && raw[3] === 2 && raw[4] === 8, recognise: (raw) => M.isOwn(kind, raw), describe, tidySend, skipOnSend, readFile,
    files: [{ kind: ID, label: `${NAME} file`, accept: FILES, ext: '.km6', identify: (bytes, name) => { const l = M.setupsIn(kind, u8(bytes)); return l ? { name: String(name).replace(/\.[^.]*$/, '') || `${NAME} setups`, notes: `${l.length} setup${l.length > 1 ? 's' : ''}` } : null; }, patches: (bytes) => (M.setupsIn(kind, u8(bytes)) ?? []).map((data) => ({ object: 'setup', name: P.nameOf(data), data })) }],
    midiNotes: [
      seven ? 'Bank select MSB 0, LSB 2 or 3 with a program change chooses one of the 256 setups.' : 'Bank select MSB 1, LSB 0 to 25 with program change 1 to 8 chooses one of the 208 setups.', 'Each section also takes notes and controllers on its own channel when Receive Mode is not Panel.',
      ...(kind === 'mp7' ? ['System 1.16 passes over the messages for its MIDI OUT zones, but for volume and knobs. Use a .KM6 file for them.'] : []), ...(se ? [] : ['Controller numbers above 27 (MP7) or 17 (MP11) for the pedals of the MIDI OUT zones can only be set on the panel or with a file.']),
    ],
    simulate, objects: [setup, system].filter(Boolean), _test: { stateOf, messages, readSetup, readSystem, bytesOf, ORDER, zones },
  };
}
