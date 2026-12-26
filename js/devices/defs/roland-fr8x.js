// Roland V-Accordion FR-8x (2013), OS 2.53: reeds of 20 accordions, three orchestras, a tone wheel organ and drums, in 101 sets. Read from its own
// OS (SH-2A; the update file holds all of it) and run in an emulator (tools/roland/arr); no unit was connected. docs/devices/roland-fr-8x.md
//
// Model ID 00 00 00 39, RQ1 / DT1, 4-byte addresses, device ID always 17: the maker gives no document for these messages. It answers only on USB.
// The blocks and parameters are in roland-fr8x-data.js, its files in roland-fr8x-files.js.
//
// Messages that are orders, not data (found in the OS):
//   RQ1 70 00 00 00 / 71 00 00 00     the version / what the unit has selected (STATUS)
//   DT1 72 00 00 00 = 0 n / 1 n       select treble register n / bass register n
//   DT1 73 00 00 00 = 0 hi lo 0       select set 0-100
//   DT1 76 00 00 00 = hi lo (from 1) and nine flags     writes the set into the flash memory; the unit answers with 76 00 00 00 when it is done
//   DT1 77 00 00 00 = 0F              the same for the system data
//   DT1 74 00 00 00 = 0 0 0 2, bank (hi, lo), number, 0, 20 characters     saves the current set as a user program
// Never sent: DT1 71 (the buttons of the unit: a wrong one leaves the editor and the unit apart) and model 00 7C (its test and update messages).
import { COMMON_MODEL, unit, emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { rq1, dt1, parseDt1, readBlock, addrToInt, intToAddr, checksum } from '../../core/midi/roland.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { programList } from '../generic/program-list.js';
import { hashBytes, clamp, tidy, nearestName } from './translate-helpers.js';
import * as D from './roland-fr8x-data.js';
import * as F from './roland-fr8x-files.js';
import { filesPage } from './roland-fr8x-page.js';

const { MODEL, SETS, range, OBJECTS, setOf, regOf } = D, ID = 'roland-fr8x', N = 'FR-8x', DEVICE = 0x10, FULLSET = 0x200000;
const asBytes = (m) => Uint8Array.from(m), isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((x, i) => raw[3 + i] === x), order = (raw) => (isOurs(raw) && raw[7] === 0x12 && raw[8] >= 0x70 ? raw[8] : 0);
const block = (api, a, n) => readBlock(api.g.client, MODEL, DEVICE, intToAddr(a), n), say = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);

// ------------------------------------------------------------------ orders and answers
const STATUS = { set: 0, treble: 2, bass: 3, orch1: 4, orch2: 5, obass: 6, ochord: 7, ofbass: 8, organ: 9, mode: 11 };
/** Sends a message and waits for the DT1 that answers it at `at` (its first address byte). */
async function ask(api, m, at, timeout = 2500) { let d = null; await api.g.client.request(asBytes(m), { collect: (_m, raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok || p.addr[0] !== at) return false; d = p.data; return true; }, complete: () => !!d, timeout }); if (!d) throw new Error('No reply to the data request.'); return d; }
async function status(api) { const d = await ask(api, rq1(MODEL, DEVICE, [0x71, 0, 0, 0], 16), 0x71), free = !(d[STATUS.mode] & 4), at = (k) => d[STATUS[k]] ?? 0; return { set: d[0] * 128 + d[1], free, reg: { set: 0, treble: at('treble'), bass: free ? 0 : at('bass'), fbass: free ? at('bass') : 0, orch1: at('orch1'), orch2: at('orch2'), organ: at('organ'), obass: at('obass'), ochord: at('ochord'), ofbass: at('ofbass') } }; }
const selectSet = (s) => dt1(MODEL, DEVICE, [0x73, 0, 0, 0], [0, s >> 7, s & 127, 0]), selectRegister = (bass, n) => dt1(MODEL, DEVICE, [0x72, 0, 0, 0], [bass ? 1 : 0, n, 0, 0]);
const storeSet = (s) => dt1(MODEL, DEVICE, [0x76, 0, 0, 0], [(s + 1) >> 7, (s + 1) & 127, 0, 1, 1, 1, 1, 1, 1, 1, 1]), storeSystem = () => dt1(MODEL, DEVICE, [0x77, 0, 0, 0], [0x0f, 0, 0, 0]);
const saveProgram = (bank, num, name) => dt1(MODEL, DEVICE, [0x74, 0, 0, 0], [0, 0, 0, 2, bank >> 7, bank & 127, num, 0, ...D.putText(new Uint8Array(20), 0, 20, name)]);

// ------------------------------------------------------------------ reading
async function readObject(api, key, s, n) { const d = D.initData(key, s, n); for (const b of OBJECTS[key].blocks) d.set(await block(api, D.addressOf(key, b, s, n), b.n), b.at); return d; }
async function readNow(api, key) { if (!OBJECTS[key].head) return readObject(api, key, 0, 0); const st = await status(api), n = Math.min(st.reg[key], OBJECTS[key].count - 1); return readObject(api, key, Math.min(st.set, SETS - 1), n); }
/** A whole set with one request; what did not arrive is asked for again. */
export async function readWhole(api, s, tell = null) {
  const w = new Uint8Array(F.WHOLESIZE), base = D.setBase(s), have = new Set(), take = (raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok) return false; const a = addrToInt(p.addr) - base, b = F.WHOLE.find((x) => x.a === a); if (!b || p.data.length !== b.n) return a >= 0 && a < FULLSET; w.set(p.data, b.at); have.add(b); if (tell && have.size % 40 === 0) tell(have.size / F.WHOLE.length); return true; };
  await api.g.client.request(asBytes(rq1(MODEL, DEVICE, intToAddr(base), FULLSET)), { collect: (m, raw) => take(raw ?? m.raw), complete: () => have.size === F.WHOLE.length, quiet: 800, resolveOnQuiet: true, timeout: 4000 }); for (const b of F.WHOLE) if (!have.has(b)) w.set(await block(api, base + b.a, b.n), b.at); return w;
}

// ------------------------------------------------------------------ writing: into the unit's memory, and from there into its flash memory
async function flash(api, m, what) { api.g.setBusy?.(1, `Storing ${what}`); try { await ask(api, m, 0x76, 30000); } catch (e) { if (e?.cancelled) throw e; throw new Error(`The ${N} did not say that it stored ${what}. Read it again to check it.`); } finally { api.g.setBusy?.(0); } }
const setLabel = (s) => (s < 100 ? `set ${s + 1}` : 'the working set');
async function storeNow(api) { const s = setOf(api.data); if (!(await api.confirm('Store set', `Stores ${setLabel(s)} in the ${N} with all its registers as you hear them now. The set it has stored is replaced.`, 'Store set'))) return false; await flash(api, storeSet(s), setLabel(s)); api.toast(`Stored ${setLabel(s)}.`, 'good'); return true; }
async function storeSystemNow(api) { if (!(await api.confirm('Store system', `Stores the system and MIDI settings that the ${N} has now. They replace those it has stored.`, 'Store system'))) return false; await flash(api, storeSystem(), 'the system'); api.toast('Stored the system settings.', 'good'); return true; }
/** Sends a whole set to set s, keeps what was there, stores it and compares. */
export async function sendWhole(api, w, s, { store = true, keep = true } = {}) {
  const g = api.g; try {
    if (keep) { g.setBusy?.(1, `Copying ${setLabel(s)}`); const old = await readWhole(api, s); keepOld(api, F.wholeMessages(old, s, DEVICE), store ? [s] : []); }
    let i = 0; for (const m of F.wholeMessages(w, s, DEVICE)) { if (!(i++ % 40)) g.setBusy?.(1, `Sending ${setLabel(s)}`); await g.client.send(asBytes(m)); } if (store) await flash(api, storeSet(s), setLabel(s));
    g.setBusy?.(1, `Checking ${setLabel(s)}`); const back = await readWhole(api, s); return w.every((v, k) => v === back[k]);
  } finally { g.setBusy?.(0); }
}
const setChoices = (g) => range(SETS, (s) => { const n = g.slotNames?.set?.get(`0:${s}`); return { value: String(s), label: `${D.setName(s)}${n ? ` ${n}` : ''}` }; });
async function copySet(api) {
  const l = setChoices(api.g), now = String(setOf(api.data)), f = await api.form('Copy set', [{ key: 'from', label: 'Copy', type: 'select', options: l, value: now }, { key: 'to', label: 'To', type: 'select', options: l, value: now }], 'Copy', 'All registers and settings of the set. The set in "To" is replaced and stored. The editor keeps a copy of it for Put back.'); if (!f) return false;
  const from = Number(f.from), to = Number(f.to); if (from === to) { api.toast('Choose two different sets.', 'info'); return false; } api.g.setBusy?.(1, `Reading ${setLabel(from)}`); const w = await readWhole(api, from), ok = await sendWhole(api, w, to); api.g.setSlotName?.('set', 0, to, F.wholeName(w)); api.toast(ok ? `Copied ${setLabel(from)} to ${setLabel(to)}.` : `The ${N} did not take all of ${setLabel(to)}. Copy it again.`, ok ? 'good' : 'warn', 7000); return ok;
}
async function toProgram(api) {
  const f = await api.form('Save as user program', [{ key: 'bank', label: 'Bank', type: 'number', value: 1, min: 1, max: 100 }, { key: 'num', label: 'Number', type: 'number', value: 1, min: 1, max: 14 }, { key: 'name', label: 'Name', value: D.nameOf('set', api.data), maxlength: 20 }], 'Save', `Saves the set that is selected on the ${N}, as you hear it now. The program at this place is replaced. No message can read it first: save the user programs to a USB stick on the unit if you want to keep them.`); if (!f) return false;
  const bank = clamp(f.bank, 1, 100), num = clamp(f.num, 1, 14); await flash(api, saveProgram(bank - 1, num - 1, f.name), `user program ${bank}/${num}`); api.toast(`Saved user program ${bank}/${num}.`, 'good'); return true;
}

// ------------------------------------------------------------------ a copy before a store (def.beforeWrite)
const olds = new WeakMap(), oldOf = (g) => olds.get(g), keepOld = (api, msgs, sets) => { olds.set(api.g, { msgs, sets }); };
async function beforeWrite(api, msgs) {
  const writes = msgs.map(asBytes).filter((m) => D.places(m)), sets = new Set(msgs.map(asBytes).filter((m) => order(m) === 0x76).map((m) => m[12] * 128 + m[13] - 1)); if (!writes.length) return true; const kept = [];
  try { for (const m of writes) { api.g.setBusy?.(1, 'Copying what this replaces'); const a = Array.from(m.slice(8, 12)); kept.push(dt1(MODEL, DEVICE, a, Array.from(await block(api, addrToInt(a), m.length - 14)))); } } catch (e) { if (!e?.cancelled) api.toast(`Nothing was sent: the ${N} did not give a copy of what this replaces. ${e.message}`, 'warn', 9000); return false; } finally { api.g.setBusy?.(0); }
  keepOld(api, kept, [...sets]); api.toast('The editor has a copy of what this replaces.', 'info', 9000, { actions: [{ label: 'Put back', title: 'Sends the copy', run: () => sendOld(api) }] }); return true;
}
export async function sendOld(api) { const o = oldOf(api.g); if (!o) { api.toast('There is no copy: nothing was sent from here.', 'info'); return false; } for (const m of o.msgs) await api.g.client.send(asBytes(m)); for (const s of o.sets) await flash(api, storeSet(s), setLabel(s)); olds.delete(api.g); api.toast('The copy was sent.', 'good'); return true; }

// ------------------------------------------------------------------ Head Library
const P = Object.fromEntries(Object.entries(D.PARAMS_OF).map(([k, l]) => [k, new Map(l.map((p) => [`${p.group}/${p.label}`, p]))])), get = (key, d, name) => { const p = P[key].get(name); return p ? readParam(d, p) : 0; }, put = (key, d, name, v) => { const p = P[key].get(name); if (p && Number.isFinite(v)) writeParam(d, p, v); };
const FEET = [["16'", -12, 0], ["8'", 0, 0], ["8'-", 0, -1], ["8'+", 0, 1], ["4'", 12, 0], ["5-1/3'", 7, 0], ["2-2/3'", 19, 0]], BARS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], WAVE = 'rom:Accordion';
const REEDSETS = { treble: { voices: FEET.map(([f, s, x]) => [f, s, x]) }, bass: { voices: [["Bass 16'", -12, 0], ["Bass 8'", 0, 0], ["Chord 8'-4'", 7, 0], ["Chord 4'", 12, 0], ["Chord 2'", 24, 0]] }, fbass: { voices: [["16'", -12, 0], ["8'", 0, 0]] } };
const own = (key, d) => ({ family: `${ID}-${key}`, model: ID, register: toBase64(d.subarray(OBJECTS[key].head)), match: hashBytes(d.subarray(OBJECTS[key].head)) });
const SAME = { orch1: ['orch1', 'orch2'], orch2: ['orch1', 'orch2'], bass: ['bass'], fbass: ['fbass'] }; // the two orchestras differ only in the place of the portamento
function fromOwn(key, c, d, r) {
  const from = /^roland-fr8x-(\w+)$/.exec(c.extra?.family ?? '')?.[1]; if (!from || !c.extra.register || !(SAME[key] ?? [key]).includes(from)) return false; const b = fromBase64(c.extra.register); if (b.length !== OBJECTS[key].size - OBJECTS[key].head) return false; d.set(b, OBJECTS[key].head);
  if (from !== key) { const x = Uint8Array.from(d); for (const p of D.PARAMS_OF[key]) if (p.group === 'Portamento') { const q = P[from].get(`${p.group}/${p.label}`); if (q) writeParam(d, p, readParam(x, q)); } } r.mapped.push('the whole register (same family)'); return true;
}
const baseOf = (key, base) => Uint8Array.from(base?.length === OBJECTS[key].size ? base : D.initData(key));
function reedTo(key) { return (d) => {
  const osc = REEDSETS[key].voices.map(([f, coarse, fine]) => { const on = get(key, d, `${f}/Status`), l = get(key, d, `${f}/Level`); return { on: !!on && l > -41, wave: WAVE, coarse, fine: 10 * fine, level: unit(64 + l, 104) }; });
  return { model: COMMON_MODEL, kind: 'patch', name: D.nameOf(key, d), voice: { mode: 'poly' }, osc, amp: { level: 1, env: { attack: 0, decay: 0, sustain: 1, release: 0 } }, extra: own(key, d) };
}; }
function reedFrom(key) { return (c, base) => {
  const d = baseOf(key, base), r = emptyReport(); if (fromOwn(key, c, d, r)) return { data: d, report: r }; const { voices } = REEDSETS[key], osc = (c.osc ?? []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), used = new Map(), lead = key === 'bass' ? voices.slice(0, 2) : voices;
  for (const o of osc) { const s = typeof o.coarse === 'number' ? o.coarse : 0, dir = Math.sign(Math.abs(o.fine ?? 0) >= 4 ? o.fine : 0); let best = null; for (const [f, semi, x] of lead) { const cost = Math.abs(semi - s) * 4 + (x === dir ? 0 : 1); if (!best || cost < best[1]) best = [f, cost]; } used.set(best[0], Math.max(used.get(best[0]) ?? 0, o.level ?? 1)); }
  if (!used.size) used.set("8'" in Object.fromEntries(lead.map(([f]) => [f, 1])) ? "8'" : lead.at(-1)[0], 1); for (const [f] of lead) { put(key, d, `${f}/Status`, used.has(f) ? (key === 'fbass' ? 3 : 1) : 0); if (used.has(f)) put(key, d, `${f}/Level`, clamp(used.get(f) * 104 - 64, -40, 40)); }
  if (c.name) D.putText(d, ...D.NAMES[key], c.name); (osc.some((o) => /accord|bandon|musette/i.test(o.wave ?? '')) ? r.mapped : r.approximated).push('Oscillators as reeds'); if (c.filter && (c.filter.cutoff < 1 || c.filter.envDepth)) r.dropped.push('Filter (the reeds have none)'); if (c.amp?.env && ((c.amp.env.attack ?? 0) > 0.05 || (c.amp.env.sustain ?? 1) < 1)) r.dropped.push('Amp envelope (the bellows make it)'); if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('Effects'); return { data: d, report: tidy(r) };
}; }
const bars = (key, feet) => range(feet.length, (i) => D.PARAMS_OF[key].find((p) => p.key === `bar${i}`)), organOsc = (key, d, semis) => bars(key, semis).map((p, i) => { const v = readParam(d, p); return { on: v > 0, wave: 'sine', coarse: semis[i], fine: 0, level: v / 8 }; });
function organIn(key, d, c, semis, r) { const list = bars(key, semis), level = semis.map(() => 0); for (const o of (c.osc ?? []).filter((x) => x && x.on !== false)) { const s = typeof o.coarse === 'number' ? o.coarse : 0; let k = 0; semis.forEach((x, i) => { if (Math.abs(x - s) < Math.abs(semis[k] - s)) k = i; }); level[k] = Math.max(level[k], o.level ?? 1); } if (!level.some(Boolean)) level[Math.min(2, semis.length - 1)] = 1; list.forEach((p, i) => writeParam(d, p, clamp(level[i] * 8, 0, 8))); ((c.osc ?? []).every((o) => !o || o.wave === 'sine') ? r.mapped : r.approximated).push('Oscillators as drawbars'); }
function organTo(d) { const drive = get('organ', d, 'Overdrive/Switch') ? unit(get('organ', d, 'Overdrive/Drive')) : 0; return { model: COMMON_MODEL, kind: 'patch', name: D.nameOf('organ', d), voice: { mode: 'poly' }, osc: organOsc('organ', d, BARS), amp: { level: unit(41 + readParam(d, D.PARAMS_OF.organ.find((p) => p.key === 'volume')), 81), env: { attack: 0, decay: 0, sustain: 1, release: 0 } }, effects: { rotary: { type: 'rotary', level: unit(get('organ', d, 'Rotary sends/Level')) }, ...(drive ? { distortion: { type: 'overdrive', level: drive } } : {}) }, extra: own('organ', d) }; }
function organFrom(c, base) { const d = baseOf('organ', base), r = emptyReport(); if (fromOwn('organ', c, d, r)) return { data: d, report: r }; organIn('organ', d, c, BARS, r); if (c.name) D.putText(d, ...D.NAMES.organ, c.name); const x = c.effects?.distortion; if (x) { put('organ', d, 'Overdrive/Switch', x.level ? 1 : 0); put('organ', d, 'Overdrive/Drive', clamp(x.level * 127, 0, 127)); r.mapped.push('Overdrive'); } if (c.filter && (c.filter.cutoff < 1 || c.filter.envDepth)) r.dropped.push('Filter (the organ has none)'); return { data: d, report: tidy(r) }; }
const TONENAMES = D.TONES.map((t) => t[0]), centre = (v) => unit(v + 64), off = (x) => clamp((x ?? 0.5) * 127 - 64, -64, 63), WHEELS = { orch1: BARS, orch2: BARS, ochord: BARS, ofbass: BARS, obass: [-12, 0] };
/** Waves without a name of a sound -> a tone of the unit that is near. */
const NEAR = { saw: 'Super Poly', supersaw: 'Super Poly', square: 'CC Solo', triangle: 'Flute1', sine: 'Ocarina', noise: 'Sweep Pad', feedback: 'Big Lead' };
function orchTo(key) { return (d) => {
  const wheel = D.isWheel(d, D.toneAt(key)), name = D.nameOf(key, d), g = (l) => get(key, d, l), low = key !== 'orch1' && key !== 'orch2'; return {
    model: COMMON_MODEL, kind: 'patch', name, voice: { mode: g('Portamento/Poly') === 1 ? 'mono' : 'poly', octave: clamp(g('Tone/Octave'), -2, 2), portamento: { on: (g('Portamento/Portamento Time') || 0) > 0, time: unit(g('Portamento/Portamento Time') || 0) } },
    osc: wheel && low ? organOsc(key, d, WHEELS[key]) : [{ wave: `rom:${name}`, coarse: 0, fine: 0 }], filter: { type: 'lpf', cutoff: centre(g('Sound/Cutoff')), resonance: centre(g('Sound/Resonance')) }, amp: { level: unit(41 + g('Tone/Volume'), 81), env: { attack: centre(g('Sound/Attack')), decay: centre(g('Sound/Decay')), sustain: 1, release: centre(g('Sound/Release')) } },
    lfo: [{ rate: centre(g('Sound/Rate')), fade: centre(g('Sound/Delay')) }], pitch: { lfo1: Math.max(0, g('Sound/Depth') / 64) }, effects: { reverb: { type: 'reverb', level: unit(g('Effect sends/Reverb')) }, chorus: { type: 'chorus', level: unit(g('Effect sends/Chorus')) }, delay: { type: 'delay', level: unit(g('Effect sends/Delay')) } }, extra: own(key, d) };
}; }
function orchFrom(key) { return (c, base) => {
  const d = baseOf(key, base), r = emptyReport(); if (fromOwn(key, c, d, r)) return { data: d, report: r }; const tone = D.PARAMS_OF[key].find((p) => p.key === 'tone'), allowed = new Set(tone.options.map(([v]) => v)), low = key !== 'orch1' && key !== 'orch2', osc = (c.osc ?? []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), sines = osc.length > 2 && osc.every((o) => o.wave === 'sine');
  if (sines && low) { writeParam(d, tone, { obass: 2 }[key] ?? 1); organIn(key, d, c, WHEELS[key], r); } else {
    const wave = String(osc[0]?.wave ?? ''), rom = /^(rom|sample):/.test(wave), exact = rom ? TONENAMES.indexOf(wave.replace(/^\w+:/, '')) : -1; let i = exact; if (i < 0 && sines) i = TONENAMES.indexOf('Organ Flute'); if (i < 0) i = nearestName(rom ? wave.replace(/^\w+:/, '') : c.name ?? '', TONENAMES); if ((i < 0 || !allowed.has(i)) && NEAR[wave]) i = TONENAMES.indexOf(NEAR[wave]); if (i < 0 || !allowed.has(i)) i = readParam(d, tone);
    if (i >= 0) writeParam(d, tone, i); if (exact >= 0) r.mapped.push('Tone'); else r.approximated.push(`Sound → ${TONENAMES[i] ?? 'the tone it had'}`); if (osc.length > 1) r.dropped.push('More than one oscillator (a register plays one tone)');
  }
  const set = (l, v, what) => { if (v === undefined || !P[key].has(l)) return; put(key, d, l, v); if (what) r.mapped.push(what); }, e = c.amp?.env, f = c.filter, same = /^(rom|sample):/.test(c.osc?.[0]?.wave ?? '') && c.extra?.model === ID;
  if (e && same) { set('Sound/Attack', off(e.attack)); set('Sound/Decay', off(e.decay)); set('Sound/Release', off(e.release), 'Envelope'); } else if (e) { set('Sound/Attack', clamp((e.attack ?? 0) * 63, 0, 63)); set('Sound/Release', clamp((e.release ?? 0) * 63, 0, 63)); r.approximated.push('Amp envelope (added to that of the tone)'); }
  if (f?.cutoff !== undefined) { if (same) { set('Sound/Cutoff', off(f.cutoff)); set('Sound/Resonance', off(f.resonance)); } else { set('Sound/Cutoff', clamp((f.cutoff - 1) * 64, -64, 0)); set('Sound/Resonance', clamp((f.resonance ?? 0) * 63, 0, 63)); } r[same ? 'mapped' : 'approximated'].push('Filter (added to that of the tone)'); }
  if (typeof c.amp?.level === 'number') set('Tone/Volume', clamp(c.amp.level * 81 - 41, -41, 40), 'Volume'); if (typeof c.voice?.octave === 'number') set('Tone/Octave', clamp(c.voice.octave, -3, 3), 'Octave'); if (c.voice?.mode) set('Portamento/Poly', c.voice.mode === 'poly' ? 0 : 1, 'Mono or poly'); if (c.voice?.portamento) set('Portamento/Portamento Time', c.voice.portamento.on ? clamp((c.voice.portamento.time ?? 0) * 127, 0, 127) : 0, 'Portamento');
  for (const [k, l] of [['reverb', 'Reverb'], ['chorus', 'Chorus'], ['delay', 'Delay']]) if (typeof c.effects?.[k]?.level === 'number') set(`Effect sends/${l}`, clamp(c.effects[k].level * 127, 0, 127), l); return { data: d, report: tidy(r) };
}; }

// ------------------------------------------------------------------ the objects
const firstOf = (msgs) => { for (const m of msgs) { const l = D.places(asBytes(m)); if (l) return l; } return null; };
function fromSyx(key) { return (msgs) => {
  let d = null, s = 0, n = 0; const o = OBJECTS[key]; for (const m of msgs) for (const p of D.places(asBytes(m)) ?? []) { if (p.key !== key) continue; if (!d) { if (o.extra && p.at === o.blocks.at(-1).at) continue; ({ s, n } = p); d = D.initData(key, s, n); } if (p.s === s && p.n === n) d.set(p.data, p.at); }
  if (d && o.extra) for (const m of msgs) for (const p of D.places(asBytes(m)) ?? []) if (p.key === key && p.s === s && p.n === n && p.at === o.blocks.at(-1).at) d.set(p.data, p.at); return d;
}; }
const receive = (key) => (raw, data) => { const l = D.places(raw)?.filter((p) => p.key === key && (!OBJECTS[key].head || (p.s === setOf(data) && (OBJECTS[key].count === 1 || p.n === regOf(data))))); if (!l?.length) return null; const d = Uint8Array.from(data); for (const p of l) d.set(p.data, p.at); return d; };
/** A whole send goes to the register that the page shows, also when the sound came from a file or from the Head Library. */
const target = (key, d, ctx) => { const now = ctx?.data?.[key]; return now?.length === d.length ? now : d; };
const toSyx = (key) => (d) => D.writeMessages(key, d, DEVICE).flat();
const PUT_OLD = { label: 'Put back', title: 'Sends what the last store from here replaced', needs: 'sysex', sends: true, disabled: (g) => (oldOf(g) ? null : 'Nothing was stored from here'), run: sendOld };
const STORE = { label: 'Store set', title: 'Keeps the set with all its registers, as you hear it now, when the power goes off', needs: 'sysex', run: storeNow };
const banks = range(SETS, (s) => [s, s < 100 ? `Set ${s + 1}` : 'Working set']);
const place = (key, section, label) => [{ key: 'inSet', section, group: 'Place', label: 'Set', offset: 0, max: SETS - 1, ...programList({ object: 'set', count: SETS, label: D.setName }), generator: false, send: () => [], help: `Changes and ${key === 'set' ? 'Send' : 'Send register'} go to this set` }, ...(OBJECTS[key].count > 1 ? [{ key: 'inReg', section, group: 'Place', label: 'Register', offset: 1, options: range(OBJECTS[key].count, (n) => [n, label(n)]), generator: false, send: () => [], help: 'Changes and Send register go to this register' }] : [])];
const HEARD = `You hear each change at once. The ${N} forgets it at power off: use Store set.`, regNo = (n) => String(n + 1);
function register(key, page, icon, label, sections, more = {}) {
  const o = OBJECTS[key], params = [...place(key, sections[0].key, regNo), ...D.PARAMS_OF[key]], nm = D.NAMES[key], { recall, note, ...rest } = more; return {
    key, page, icon, label, size: o.size, init: () => D.initData(key), fetch: (api) => readNow(api, key), params, sections, cols: 3, name: (d) => D.nameOf(key, d), namesFrom: ['set'], note: note ? `${HEARD} ${note}` : HEARD, receive: receive(key), actions: [STORE, PUT_OLD],
    ...(nm ? { nameField: { length: nm[1], get: (d) => D.nameOf(key, d), set: (d, t) => D.putText(Uint8Array.from(d), nm[0], nm[1], t), send: (d) => D.changeMessage(key, d, nm[0], nm[1], DEVICE), help: `${nm[1]} characters at most` } } : {}),
    sendAll: { memory: false, label: 'Send register', title: `Sends the whole register to the place shown in Set and Register. Store set keeps it`, build: (d, ctx) => { const t = target(key, d, ctx); return D.writeMessages(key, d, DEVICE, setOf(t), regOf(t)); } }, toSyx: toSyx(key), fromSyx: fromSyx(key),
    slots: { label: 'Registers', banks, count: o.count, slotLabel: (_b, i) => regNo(i), name: (d) => D.nameOf(key, d), fetch: (api, b, i) => readObject(api, key, b, i), fetchName: async (api, b, i) => { const [a, n] = D.nameAddress(key, b, i), d = await block(api, a, n); return nm ? String.fromCharCode(...d.map((c) => (c > 31 && c < 127 ? c : 32))).trimEnd() : D.toneName(d, 0); }, writable: () => true, store: (b, i, _ctx, d) => [...D.writeMessages(key, d, DEVICE, b, i), storeSet(b)], stored: stored(key), ...(recall ? { recall } : {}) }, ...rest,
  };
}
/** After a store: the unit answers with 76 when the flash memory is written; until then it does not answer a request. */
const stored = (key) => async (api, b, i, d) => { const was = await readObject(api, key, b, i); return was.every((v, k) => k < OBJECTS[key].head || v === d[k]); };
const choose = (bass) => (b, i) => [selectSet(b), selectRegister(bass, i)];
const MFXTAB = { key: 'mfx', label: 'Multi effect' }, REGISTER_ONLY = `Choose the register on the ${N}, then use Get from device: no message selects it.`, WHEELNOTE = (t) => `With the tone ${t} the tab Organ holds the drawbars. The sound's own effects are not loaded when you choose a tone here: on the ${N} they are.`;
const treble = register('treble', 'Treble', '♩', 'Treble register', [{ key: 'reeds', label: 'Reeds' }, { key: 'sound', label: 'Sound' }, MFXTAB, { key: 'midi', label: 'MIDI' }], { autoLoad: true, recall: choose(0), toCommon: reedTo('treble'), fromCommon: reedFrom('treble') });
const bass = register('bass', 'Bass', '♭', 'Bass and chord register', [{ key: 'reeds', label: 'Reeds' }, { key: 'sound', label: 'Sound' }, { key: 'midi', label: 'MIDI' }], { recall: choose(1), toCommon: reedTo('bass'), fromCommon: reedFrom('bass'), note: 'They play when Bass section on the page Set is Bass & Chord.' });
const fbass = register('fbass', 'Free bass', '♮', 'Free bass register', [{ key: 'reeds', label: 'Reeds' }, { key: 'sound', label: 'Sound' }, { key: 'midi', label: 'MIDI' }], { recall: choose(1), toCommon: reedTo('fbass'), fromCommon: reedFrom('fbass'), note: 'They play when Bass section on the page Set is Free Bass.' });
const TONETABS = [{ key: 'tone', label: 'Tone' }, MFXTAB, { key: 'midi', label: 'MIDI' }], WHEELTABS = [{ key: 'tone', label: 'Tone' }, { key: 'organ', label: 'Organ' }, MFXTAB, { key: 'midi', label: 'MIDI' }];
const orchestra = (key, page, icon, label, tabs, note) => register(key, page, icon, label, tabs, { toCommon: orchTo(key), fromCommon: orchFrom(key), note: `${note ? `${note} ` : ''}${REGISTER_ONLY}` });
const orch1 = orchestra('orch1', 'Orchestra 1', '♫', 'Orchestra 1 register', TONETABS, `The tone TW Upper plays the page Organ. The effects that a tone has of its own are not loaded when you choose it here: on the ${N} they are.`);
const orch2 = orchestra('orch2', 'Orchestra 2', '♬', 'Orchestra 2 register', TONETABS, `The effects that a tone has of its own are not loaded when you choose it here: on the ${N} they are.`);
const obass = orchestra('obass', 'Orchestra bass', '♪', 'Orchestra bass register', WHEELTABS.filter((x) => x !== MFXTAB), 'With the tone TW Pedal the tab Organ holds the drawbars.');
const ochord = orchestra('ochord', 'Orchestra chord', '♯', 'Orchestra chord register', WHEELTABS, WHEELNOTE('TW Lower')), ofbass = orchestra('ofbass', 'Orchestra free bass', '𝄢', 'Orchestra free bass register', WHEELTABS, WHEELNOTE('TW Lower'));
const organ = register('organ', 'Organ', '≡', 'Organ register', [{ key: 'organ', label: 'Organ' }], { toCommon: organTo, fromCommon: organFrom, note: REGISTER_ONLY });
const set = {
  key: 'set', page: 'Set', icon: '◫', label: 'Set', size: OBJECTS.set.size, autoLoad: true, mainlib: false, init: () => D.initData('set'), fetch: (api) => readNow(api, 'set'), params: [...place('set', 'set'), ...D.PARAMS_OF.set], namesFrom: ['set'], cols: 3, name: (d) => D.nameOf('set', d),
  sections: [{ key: 'set', label: 'Set' }, { key: 'fx', label: 'Effects' }, { key: 'drums', label: 'Drums' }, { key: 'links', label: 'Drum links' }], note: `${HEARD} The registers of the set have pages of their own.`, receive: receive('set'),
  nameField: { length: 8, get: (d) => D.nameOf('set', d), set: (d, t) => D.putText(Uint8Array.from(d), ...D.NAMES.set, t), send: (d) => D.changeMessage('set', d, ...D.NAMES.set, DEVICE), help: '8 characters at most' },
  actions: [STORE, PUT_OLD, { label: 'Copy set...', title: 'Copies a whole set with all its registers to another place and stores it', needs: 'sysex', run: copySet }, { label: 'Save as user program...', title: `Saves the set selected on the ${N} into one of its 1400 user programs`, needs: 'sysex', run: toProgram }],
  sendAll: { memory: false, label: 'Send set settings', title: 'Sends the settings of this page, not the registers. Store set keeps them', build: (d, ctx) => D.writeMessages('set', d, DEVICE, setOf(target('set', d, ctx)), 0) }, toSyx: toSyx('set'), fromSyx: fromSyx('set'),
  slots: { label: 'Sets', banks: [[0, 'Sets']], count: SETS, slotLabel: (_b, i) => D.setName(i), name: (d) => D.nameOf('set', d), autoNames: [0], fetch: (api, _b, i) => readObject(api, 'set', i, 0), fetchName: async (api, _b, i) => { const [a, n] = D.nameAddress('set', i, 0), d = await block(api, a, n); return String.fromCharCode(...d).trimEnd(); }, writable: () => true, recall: (_b, i) => [selectSet(i)], store: (_b, i, _ctx, d) => [...D.writeMessages('set', d, DEVICE, i, 0), storeSet(i)], stored: async (api, _b, i, d) => stored('set')(api, i, 0, d), note: () => 'Store writes the settings of this page into a set. Copy set also takes the registers.' },
};
const STORESYSTEM = { label: 'Store system', title: 'Keeps the system and MIDI settings when the power goes off', needs: 'sysex', run: storeSystemNow }, FORGETS = `Changes work at once. The ${N} forgets them at power off: use Store system.`;
const systemLike = (key, page, icon, label, more) => ({ key, page, icon, label, size: OBJECTS[key].size, autoLoad: true, mainlib: false, init: () => D.initData(key), fetch: (api) => readNow(api, key), params: D.PARAMS_OF[key], cols: 3, note: FORGETS, receive: receive(key), actions: [STORESYSTEM, PUT_OLD], sendAll: { memory: false, label: `Send to ${N}`, title: `Sends all settings of this page. ${STORESYSTEM.label} keeps them`, build: (d) => D.writeMessages(key, d, DEVICE) }, toSyx: toSyx(key), fromSyx: fromSyx(key), ...more });
const START = [D.OBJECTS.system.blocks.find((b) => b.k === 'glob').at + 0x29, 8];
const system = systemLike('system', 'System', '⚙', 'System', { sections: [{ key: 'general', label: 'General' }, { key: 'scales', label: 'User scales' }, { key: 'switches', label: 'Switches' }], namesFrom: ['set'], params: D.PARAMS_OF.system.map((p) => (p.label === 'Start-up Set' ? { ...p, ...programList({ object: 'set', count: 100, label: D.setName }), format: undefined } : p)),
  nameField: { label: 'Start-up text', length: START[1], get: (d) => String.fromCharCode(...d.slice(START[0], START[0] + START[1])).trimEnd(), set: (d, t) => D.putText(Uint8Array.from(d), ...START, t), send: (d) => D.changeMessage('system', d, ...START, DEVICE), help: '8 characters at most' }, note: `${FORGETS} Bellows and key curves, the arrangement of the bass buttons and the type of a USB device are only on the unit.` });
const midi = systemLike('midi', 'MIDI', '⇄', 'MIDI', { sections: [{ key: 'parts', label: 'MIDI channels' }, { key: 'messages', label: 'Messages' }, ...D.PARTS.map(([l], i) => ({ key: `part${i}`, label: l }))], multi: { tab: 'parts', label: 'Parts', count: D.PARTS.length, section: (i) => `part${i}`, partLabel: (i) => D.PARTS[i][0], on: (i, d) => readParam(d, D.PARAMS_OF.midi.find((p) => p.section === `part${i}` && p.label === 'Channel')) < 16, columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Expression', params: ['Expression to MIDI'] }] } });
const objects = [set, treble, bass, fbass, orch1, organ, orch2, obass, ochord, ofbass, midi, system];

// ------------------------------------------------------------------ messages of files and of the unit
const LABELS = Object.fromEntries(objects.map((o) => [o.key, o.label]));
function libraryItems(msgs) {
  const items = [], once = new Map(); for (const m of msgs) {
    const l = D.places(asBytes(m)), seen = new Set(); if (!l) { let it = once.get('other'); if (!it) once.set('other', it = { key: 'other', label: `Other ${N} messages`, object: null, name: '', msgs: [] }); it.msgs.push(m); continue; }
    for (const p of l) { const k = OBJECTS[p.key].head ? `${p.key}-${p.s}-${p.n}` : p.key; if (seen.has(k)) continue; seen.add(k); let it = once.get(k); if (!it) { it = { key: k, label: !OBJECTS[p.key].head ? LABELS[p.key] : `Set ${D.setName(p.s)}${p.key === 'set' ? '' : `, ${LABELS[p.key].toLowerCase()} ${p.n + 1}`}`, object: p.key, name: '', msgs: [] }; once.set(k, it); items.push(it); } it.msgs.push(m); }
  }
  for (const it of items) { const d = it.object && OBJECTS[it.object].head ? fromSyx(it.object)(it.msgs) : null; if (d) it.name = D.nameOf(it.object, d); } if (once.has('other')) items.push(once.get('other')); return items.filter((it) => it.object !== 'organ' || it.msgs.length > 1);
}
/** Messages that this editor never lets out. */
function neverSend(b) {
  if (b[0] !== 0xf0 || b[1] !== 0x41) return null; if (b[3] === 0 && b[4] === 0x7c) return 'the test and update messages of the unit'; const o = order(b); if (!o) return null;
  return o === 0x71 ? 'messages that press buttons of the unit' : ![0x72, 0x73, 0x74, 0x76, 0x77].includes(o) ? 'orders of an unknown use' : o === 0x73 && b[12] ? 'messages that select a user program' : null;
}
const what = (raw) => { const l = D.places(raw); if (!l) return ''; const p = l[0]; return OBJECTS[p.key].head ? `set ${D.setName(p.s)}${p.key === 'set' ? '' : ` ${LABELS[p.key].toLowerCase()} ${p.n + 1}`}` : LABELS[p.key].toLowerCase(); };
const askSystem = () => [rq1(MODEL, DEVICE, intToAddr(0x80000), 0x50004)];
const ORDERS = { 0x70: 'version', 0x71: 'status', 0x72: 'select register', 0x73: 'select set', 0x74: 'save user program', 0x76: 'store set', 0x77: 'store system' };
export default {
  id: ID, name: N,
  unitSetup: [{ name: 'USB cable', value: 'connected to the computer', required: true, need: 'everything here. The unit does not answer on its MIDI sockets.', where: 'the USB COMPUTER socket' }],
  coverage: 'Edits the 101 sets with all registers (reeds, bass, free bass, orchestras, organ), the effects with 84 multi effects, drums, MIDI and system. Copies sets, saves user programs, opens and changes its files. From its own OS 2.53 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: DEVICE }, minGap: 10, gapAfter: (b) => { const o = order(b); return o === 0x73 ? 300 : o === 0x72 ? 100 : 0; }, simulate, sds: false,
  probe: { bytes: () => rq1(MODEL, DEVICE, [0x70, 0, 0, 0], 16), match: (raw) => { const p = parseDt1(raw, MODEL); return !!p?.ok && p.addr[0] === 0x70; } },
  speedTest: { target: { object: 'set', label: 'Set (effects)', read: (api) => block(api, D.setBase(setOf(api.data ?? D.initData('set'))) + 0x18, 0x1b), write: (data) => [dt1(MODEL, DEVICE, intToAddr(D.setBase(0) + 0x18), Array.from(data))] } },
  describe: (raw) => { if (!isOurs(raw)) return null; const addr = Array.from(raw.slice(8, 12), (x) => x.toString(16).padStart(2, '0')).join(' '), o = raw[8] >= 0x70 ? ORDERS[raw[8]] ?? '' : what(raw); if (raw[7] === 0x11) return `${N} RQ1 ${addr}${o ? ` ${o}` : ''} size ${addrToInt(Array.from(raw.slice(12, 16)))}`; return raw[7] === 0x12 ? `${N} DT1 ${addr} ${o} (${raw.length - 14} bytes)` : null; },
  recognise: (raw) => !!D.places(raw), isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[7] === 0x11, libraryItems, neverSend, beforeWrite, skipOnSend: (b) => neverSend(b) ?? (order(asBytes(b)) ? 'orders to the unit (select, store): use the buttons of the editor' : null),
  fullDump: [{ label: 'System and MIDI', bytes: askSystem, expect: 52, accept: (raw) => { const p = parseDt1(raw, MODEL); return !!p?.ok && addrToInt(p.addr) < FULLSET && p.addr[0] < 0x70; } }, ...range(SETS, (s) => ({ label: s < 100 ? `Set ${s + 1}` : 'Working set', group: 'Sets', optional: true, entry: s < 100 ? `Set ${s + 1}` : 'Working set', slot: s, expect: F.WHOLE.length, accept: (raw) => { const p = parseDt1(raw, MODEL); return !!p?.ok && Math.floor(addrToInt(p.addr) / FULLSET) === s + 1; }, bytes: () => [rq1(MODEL, DEVICE, intToAddr(D.setBase(s)), FULLSET)] }))],
  requests: [{ label: 'System and MIDI', bytes: askSystem }, { label: 'Set 1', bytes: () => [rq1(MODEL, DEVICE, intToAddr(D.setBase(0)), FULLSET)] }],
  objects, pages: [filesPage], midiNotes: ['The unit answers only on USB. Its MIDI IN takes notes, not the messages of this editor.', 'Each part has its own MIDI channel: see the page MIDI.'], _test: { status, readNow, readObject, readWhole, sendWhole, beforeWrite, sendOld, copySet, toProgram, storeNow, storeSystemNow, storeSet, saveProgram, selectSet, selectRegister },
};

// ------------------------------------------------------------------ demo mode: answers as the OS does (compared in the emulator test)
const DEMOSETS = ['MUSETTE', 'JAZZ TRI', 'FOLK', 'ORGAN'], DEMOREEDS = [['Basson', [0]], ['Clarinet', [1]], ['Musette', [1, 2, 3]], ['Master', [0, 1, 2, 3, 4]], ['Organ', [0, 4]], ['Violin', [1, 3]], ['Piccolo', [4]]];
export function demoWhole(s) {
  const w = F.initWhole(), put1 = (key, n, f) => { const d = D.initData(key, 0, n); f(d); F.putObject(w, key, d, n); }; put1('set', 0, (d) => D.putText(d, ...D.NAMES.set, DEMOSETS[s] ?? `SET ${D.setName(s)}`)); D.putText(w, 0xa7, 20, `Demo program ${s + 1}`); const reed = D.REEDS[s % D.REEDS.length][0];
  for (let n = 0; n < 14; n++) put1('treble', n, (d) => { const [name, on] = DEMOREEDS[n % 7]; D.putText(d, ...D.NAMES.treble, name); FEET.forEach(([f], i) => { put('treble', d, `${f}/Status`, on.includes(i) ? 1 : 0); put('treble', d, `${f}/Reed Type`, reed); }); });
  for (let n = 0; n < 7; n++) { put1('bass', n, (d) => { D.putText(d, ...D.NAMES.bass, `Bass ${n + 1}`); ["Bass 16'", "Bass 8'", "Chord 4'"].forEach((f, i) => put('bass', d, `${f}/Status`, (n + 1) >> i & 1)); }); put1('fbass', n, (d) => { D.putText(d, ...D.NAMES.fbass, `Free bass ${n + 1}`); put('fbass', d, "8'/Status", 3); }); }
  for (let n = 0; n < 28; n++) { for (const key of ['orch1', 'orch2']) put1(key, n, (d) => d.set(D.TONES[3 + ((n * 7 + s) % 180)].slice(1), D.toneAt(key))); put1('organ', n, (d) => { D.putText(d, ...D.NAMES.organ, `Organ ${n + 1}`); range(9, (i) => put('organ', d, `Drawbars/${["16'", "5-1/3'", "8'"][i]}`, 8)); }); } return w;
}
export function simulate() {
  const sets = new Map(), whole = (s) => { if (!sets.has(s)) sets.set(s, demoWhole(s)); return sets.get(s); }, sys = D.SYSTEM_BLOCKS.map(([k, a]) => ({ a, d: D.initBlock(k) })), now = { set: 0, treble: 0, bass: 0 }, log = []; D.putText(sys[4].d, 0x29, 8, 'FR-8x');
  const blocks = (s) => (s < 0 ? sys.map((x) => ({ a: x.a, n: x.d.length, d: x.d, at: 0 })) : F.WHOLE.map((b) => ({ a: D.setBase(s) + b.a, n: b.n, d: whole(s), at: b.at }))), answer = (a, data) => dt1(MODEL, DEVICE, intToAddr(a), data), done = [[...dt1(MODEL, DEVICE, [0x76, 0, 0, 0], [0, 0, 0, 0])]];
  return { now, whole, log, sys, handle(m) {
    if (!isOurs(m) || m[2] !== DEVICE || checksum(Array.from(m.slice(8, -2))) !== m[m.length - 2]) return m[0] === 0xf0 ? [] : null; const a = addrToInt(Array.from(m.slice(8, 12))), data = Array.from(m.slice(12, -2));
    if (m[7] === 0x11) {
      if (m[8] === 0x70) return [answer(a, [...'RES_5482.53.110'].map((c) => c.charCodeAt(0)).concat(0))]; if (m[8] === 0x71) { const free = whole(now.set)[0x35]; return [answer(a, [now.set >> 7, now.set & 127, now.treble, now.bass, 0, 0, 0, 0, 0, 0, 16, free ? 0 : 4, 0, 0, 0, 0, 3, ...range(15, () => 0)])]; } if (m[8] > 0x70) return [];
      const end = a + addrToInt(data), s = Math.floor(a / FULLSET) - 1; if (s >= SETS) return []; return blocks(s).filter((b) => b.a < end && b.a + b.n > a).map((b) => { const lo = Math.max(a, b.a), hi = Math.min(end, b.a + b.n); return answer(lo, Array.from(b.d.slice(b.at + lo - b.a, b.at + hi - b.a))); });
    }
    if (m[7] !== 0x12) return []; if (m[8] >= 0x70) { log.push([m[8], ...data]); if (m[8] === 0x72) now[data[0] ? 'bass' : 'treble'] = data[1]; if (m[8] === 0x73 && !data[0]) now.set = data[1] * 128 + data[2]; return [0x74, 0x76, 0x77].includes(m[8]) ? done : []; }
    const s = Math.floor(a / FULLSET) - 1; if (s >= SETS) return []; for (const b of blocks(s)) { const lo = Math.max(a, b.a), hi = Math.min(a + data.length, b.a + b.n); if (lo < hi) b.d.set(data.slice(lo - a, hi - a), b.at + lo - b.a); } return [];
  } };
}
