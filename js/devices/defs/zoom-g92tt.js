// Zoom G9.2tt (system software 1.08), a guitar effects console: ten modules, two amp channels, two pedals. The patch, its messages and the
// way the unit changes it are in zoom-g92tt-format.js, the types in zoom-g92tt-data.js. See docs/devices/zoom-g92tt.md.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { partsDump } from '../generic/partsdump.js';
import { fxGenerator } from './fx-generator.js';
import * as F from './zoom-g92tt-format.js';
import { FUNCTIONS, WAVES, CYCLES } from './zoom-g92tt-data.js';

const { MODULES, P, LISTS, NOTES, TARGETS, UNIT, USERS, PRESETS, SIZE, OFF } = F;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]), equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]), flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
/** Name of a place as the display shows it: U0-1 to U9-5, u0-1 to u9-5; the presets from 100 on: A0-1 to A5-3. */
export const placeText = (n) => { const k = n >= USERS ? n - USERS : n; return `${n >= USERS ? 'A' : k < 50 ? 'U' : 'u'}${Math.floor(k % 50 / 5)}-${k % 5 + 1}`; };

// ------------------------------------------------------------------ values as text
const numbersOf = (K) => (K.sync !== undefined ? K.sync : K.max), noteFrom = (K) => (K.ms === undefined ? 0 : 1);
/** Text of value v of a parameter kind: the number of the display, or a note length in words. */
export function textOf(K, v) {
  if (K.list) return K.list === 'note' || LISTS[K.list][v] !== undefined ? LISTS[K.list][v] ?? '' : String(v); if (K.sync !== undefined && v > K.sync) return NOTES[v - K.sync - 1 + noteFrom(K)] ?? '';
  if (K.ms !== undefined) return `${K.ms + v} ms`; const n = K.from + K.step * v; return `${n > 0 && K.from < 0 ? '+' : ''}${n}${K.unit ? ` ${K.unit}` : ''}`;
}
const parser = (K) => (t) => {
  const s = String(t).trim().toLowerCase(); if (K.sync !== undefined) { const at = NOTES.findIndex((x) => x.toLowerCase() === s); if (at >= noteFrom(K) && K.sync + 1 + at - noteFrom(K) <= K.max) return K.sync + 1 + at - noteFrom(K); }
  const m = /-?\d+/.exec(s); if (!m) return null; return clamp(K.ms !== undefined ? Number(m[0]) - K.ms : (Number(m[0]) - K.from) / K.step, 0, numbersOf(K));
};

// ------------------------------------------------------------------ what a change sends: the unit takes values of a module that is on, in the channel that plays; else the whole patch goes
const whole = (d) => Object.assign([F.OPEN, F.editMessage(d)], { sendKey: 'patch:edit' });
const single = (key, m, p, v) => Object.assign([F.OPEN, F.value(m, p, v)], { sendKey: `patch:${key}` });
const G = { patch: 'Patch', arrm: 'ARRM', fn: 'Function switches' }, AB = ['A', 'B'];
const cards = MODULES.flatMap((M) => (M.two ? [0, 1] : [0]).map((ch) => ({ M, ch, key: `${M.key}${ch ? 'B' : ''}`, group: M.two ? `${M.name} ${AB[ch]}` : M.name })));
function moduleParams({ M, ch, key, group }) {
  const n = M.n, base = { section: 'fx', group }, at = (f) => F.spot(n, f, ch)[0], live = (d) => !M.two || F.channelOf(d) === ch, reason = M.two ? ` Channel ${AB[ch]} of the amp section.` : '';
  const out = [{ ...base, key: `${key}On`, label: 'Module', offset: at(0), options: [[0, 'Off'], [1, 'On']], get: (d) => F.field(d, n, 0, ch) & 1, set: (d, v) => F.setField(d, n, 0, v & 1, ch), help: `${M.title}.${reason}`, out: (d, v) => (live(d) ? single(`${key}On`, n, 0, v) : whole(d)) }];
  if (M.types.length > 1) out.push({ ...base, key: `${key}Type`, label: 'Type', offset: at(1), options: opts(M.types.map((T) => T.name)), relayout: true, get: (d) => F.typeOf(d, n, ch), set: (d, v) => { if (v !== F.typeOf(d, n, ch)) F.setType(d, n, v, ch); }, dynamic: (d) => ({ help: `${M.types[F.typeOf(d, n, ch)].what}. A new type starts with the first values of the unit` }), out: whole });
  for (const f of range(6, 2)) {
    const ids = [...new Set(M.types.map((T) => T.params[f - 2]?.id).filter(Boolean))];
    for (const id of ids) {
      const [label, K, help = ''] = P[id], all = ids.length === 1 && M.types.every((T) => T.params[f - 2]);
      out.push({
        ...base, key: `${key}${f - 1}${id}`, label, offset: at(f), get: (d) => Math.min(F.field(d, n, f, ch), K.max), set: (d, v) => { F.setField(d, n, f, clamp(v, 0, K.max), ch); if (id === 'chain') F.setField(d, n, f, v, 1 - ch); }, help,
        ...(K.list ? { options: opts(LISTS[K.list]) } : { min: 0, max: K.max, format: (v) => textOf(K, v), parse: parser(K) }), ...(all ? {} : { dynamic: (d) => (M.types[F.typeOf(d, n, ch)].params[f - 2]?.id === id ? {} : { hidden: true }) }),
        out: (d, v) => (live(d) && F.isOn(d, n, ch) ? single(`${key}${f}`, n, f, v) : whole(d)),
      });
    }
  }
  return out;
}
const byte = (key, label, section, group, offset, m, p, more) => ({ key, label, section, group, offset, get: (d) => d[offset], set: (d, v) => { d[offset] = v; }, out: (_d, v) => single(key, m, p, v), ...more });
/** Target, lowest and highest value of one place of a pedal or of the ARRM. Only targets that the types of the patch have are in the list. */
function targetParams(key, section, group, i, tail = '') {
  const m = i < 0 ? F.PAGE.arrm : F.PAGE.pedal + i, a = i < 0 ? OFF.arrm : OFF.pedal + 4 * i, used = (d) => F.targetOf(d, i), label = (t) => `${t}${tail}`, list = (d) => TARGETS.map((T, x) => [x, T.label]).filter(([x]) => x === used(d) || (F.reaches(d, x) && !(i < 0 && TARGETS[x].speed)));
  const end = (k, name, p, help) => byte(`${key}${k}`, label(name), section, group, a + p, m, p, { min: 0, max: 255, help, dynamic: (d) => { const T = TARGETS[used(d)]; return used(d) ? { min: 0, max: T.max, ...(T.kind ? { format: (v) => textOf(T.kind, v), parse: (t) => { const v = parser(T.kind)(t); return v === null ? null : Math.min(v, T.max); } } : {}) } : { hidden: true }; } });
  return [
    byte(`${key}Target`, label('Moves'), section, group, a, m, 0, { options: TARGETS.map((T, x) => [x, T.label]), relayout: true, get: used, set: (d, v) => { if (v !== used(d)) F.setTarget(d, i, v); }, dynamic: (d) => ({ options: list(d) }), help: 'Settings of the effect types that this patch uses' }),
    end('Min', 'From', 1, i < 0 ? 'One end of the movement' : 'The value with the pedal up or left'), end('Max', 'To', 2, i < 0 ? 'The other end of the movement' : 'The value with the pedal down or right. Below the first value: the other way'),
  ];
}
const PEDAL = ['Pedal 1', 'Pedal 2, up and down', 'Pedal 2, left and right'];
export const params = [
  { key: 'level', section: 'fx', group: G.patch, label: 'Patch level', offset: 4, min: 0, max: 49, get: (d) => Math.min(49, F.field(d, 0, 5)), set: (d, v) => F.setField(d, 0, 5, clamp(v, 0, 49)), format: (v) => String(2 * v + 2), parse: parser({ from: 2, step: 2, max: 49 }), help: 'Level of the whole patch, 2 to 100', out: (_d, v) => single('level', 0, 5, v) },
  { key: 'channel', section: 'fx', group: G.patch, label: 'Amp channel', offset: OFF.channel, options: opts(AB), get: F.channelOf, set: (d, v) => { d[OFF.channel] = v & 1; }, help: 'The channel that plays: each has its own ZNR, PRE-AMP and EQ', out: (_d, v) => single('channel', F.CH, 0, v) },
  { key: 'tempo', section: 'fx', group: G.patch, label: 'Tempo', offset: OFF.tempo, min: 0, max: 210, get: (d) => Math.min(210, d[OFF.tempo]), set: (d, v) => { d[OFF.tempo] = clamp(v, 0, 210); }, format: (v) => `${v + 40} BPM`, parse: parser({ from: 40, step: 1, max: 210 }), help: 'For the ARRM and for times and rates that are note lengths', out: (_d, v) => single('tempo', F.PAGE.total, 0, v) },
  ...cards.flatMap(moduleParams),
  ...PEDAL.flatMap((name, k) => range(4).flatMap((j) => {
    const i = 4 * k + j, key = `ped${i}`, group = `${name}: target ${j + 1}`;
    return [...targetParams(key, 'pedals', group, i), byte(`${key}On`, 'Pedal switch', 'pedals', group, OFF.pedal + 4 * i + 3, F.PAGE.pedal + i, 3, { options: [[0, 'No change'], [1, 'Switches the module']], get: (d) => d[OFF.pedal + 4 * i + 3] & 1, dynamic: (d) => (TARGETS[F.targetOf(d, i)].n ? {} : { hidden: true }), help: 'Press the pedal fully: the module of this target goes on or off' })];
  })),
  ...targetParams('arrm', 'auto', G.arrm, -1),
  // (the unit limits these two by the page that its display shows: a fault of its program, so the whole patch goes)
  byte('arrmWave', 'Wave', 'auto', G.arrm, OFF.arrm + 3, F.PAGE.arrm, 3, { out: whole, options: opts(WAVES), get: (d) => Math.min(7, d[OFF.arrm + 3]), dynamic: (d) => (F.targetOf(d, -1) ? {} : { hidden: true }), help: 'The way from one end to the other' }),
  byte('arrmSync', 'Cycle', 'auto', G.arrm, OFF.arrm + 4, F.PAGE.arrm, 4, { out: whole, options: opts(CYCLES), get: (d) => Math.min(20, d[OFF.arrm + 4]), dynamic: (d) => (F.targetOf(d, -1) ? {} : { hidden: true }), help: 'Length of one movement at the tempo of the patch' }),
  ...[0, 1].map((k) => byte(`fn${k + 1}`, `Function ${k + 1}`, 'auto', G.fn, OFF.fn + k, F.PAGE.total, 1 + k, { options: opts(FUNCTIONS), get: (d) => Math.min(16, d[OFF.fn + k]), help: `What the foot switch FUNCTION ${k + 1} does` })),
];
const by = (k) => params.find((p) => p.key === k);
const LAYOUT = [{ group: G.patch }, ...cards.map((c) => ({ group: c.group })), ...PEDAL.flatMap((name) => range(4, 1).map((j) => ({ group: `${name}: target ${j}` }))), { group: G.arrm }, { group: G.fn }];

// ------------------------------------------------------------------ reading
// behind: the unit plays another patch than the page shows (the page was only read, or the unit changed the patch): the next change sends all
const unit = { target: 0, undo: [], done: new Map(), behind: true }; let session; const same = (api) => { if (api?.ctx && api.ctx.loaded !== session) { session = api.ctx.loaded; unit.undo = []; unit.done = new Map(); unit.behind = true; } };
const NO_ANSWER = `No answer. On the ${UNIT}, press EXIT to leave a system page, and connect both MIDI cables: its USB port has no MIDI.`;
async function talk(api, bytes, good, timeout) { const r = await api.g.client.request(bytes, { match: (_m, raw) => good(F.parse(raw)) === true, timeout }); return F.parse(r.raw ?? r); }
/** Patch n: 0-99 the user patches, 100-127 the first presets. The sound does not change. */
async function readPatch(api, n, tries = 3) {
  same(api); for (let k = 0; ; k++) { try { return (await talk(api, F.askPatch(n), (m) => m?.what === 'patch' && m.n === n, 1200)).data; } catch (err) { if (err?.cancelled) throw err; if (k + 1 >= tries) throw new Error(NO_ANSWER); } }
}
/** Reads patch n and plays it. */
async function open(api, n) { const d = F.fit(await readPatch(api, n)); for (const m of whole(d)) await api.g.client.send(m); unit.behind = false; return d; }

// ------------------------------------------------------------------ storing: the unit takes only all 100 user patches together, on its page BulkDumpRx, and asks for each one
const PAGE = `First open BulkDumpRx on the ${UNIT}: press AMP SELECT/SYSTEM, turn TYPE to the last page, press PAGE.`;
export const patchesIn = (msgs) => { const w = new Map(); for (const m of msgs.map(F.parse)) if (m?.what === 'patch' && m.n < USERS) w.set(m.n, F.fit(m.data)); return w; };
const textFor = (w) => (w.size === 1 ? `patch ${placeText([...w.keys()][0])}` : `${w.size} patches`), busy = (api, text) => api.g.setBusy?.(text ? 1 : 0, text || undefined), pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const messagesOf = (w) => [...w].map(([n, d]) => F.patchMessage(n, d)), timing = { settle: 3600 };
async function readAll(api, text = 'Reading') { const out = []; for (const n of range(USERS)) { busy(api, `${text} patch ${n + 1}/${USERS}`); out.push(await readPatch(api, n)); } return out; }
/** All 100 patches, each one after the unit asks for it. The unit checks the CRC of each and keeps them only when all have arrived: its end mark
 * is the proof. Then it shows its system page and answers nothing until EXIT. */
async function transfer(api, all) {
  const stop = async (text) => { try { await api.g.client.send(F.END); } catch { /* the port is gone */ } throw new Error(text); };
  try { await talk(api, F.START, (m) => m?.what === 'ask' && m.n === 0, 2500); } catch (err) { if (err?.cancelled) throw err; await stop(`The ${UNIT} is not ready. ${PAGE} Nothing is changed.`); }
  for (const n of range(USERS)) {
    busy(api, `Storing: patch ${n + 1}/${USERS}`); let r; try { r = await talk(api, F.patchMessage(n, all[n]), (m) => m?.what === 'ask' || m?.what === 'end', 3000); } catch (err) { if (err?.cancelled) throw err; }
    if (n + 1 < USERS ? r?.what !== 'ask' || r.n !== n + 1 : r?.what !== 'end') await stop(`The ${UNIT} stopped at patch ${placeText(n)}. It keeps all its old patches.`);
  }
  busy(api, `Waiting for the ${UNIT}`); await pause(timing.settle);
}
async function keep(api, w) { if (!api.g.host?.library?.put) return; await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(messagesOf(w)), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
/** Writes these patches: reads all, keeps what they replace, sends all. Returns the map of what was replaced. */
async function write(api, want, backup = true) {
  try {
    const now = await readAll(api), was = new Map([...want].filter(([n, d]) => !equal(d, now[n])).map(([n]) => [n, now[n]])); if (!was.size) return was; if (backup) await keep(api, was);
    unit.behind = true; await transfer(api, now.map((d, n) => (was.has(n) ? want.get(n) : d))); unit.done = new Map([...unit.done, ...[...want].map(([n, d]) => [n, Uint8Array.from(d)])]); api.toast?.(`Stored. Press EXIT on the ${UNIT} to play and edit again.`, 'good', 8000); return was;
  } finally { busy(api, ''); }
}
/** A store: all of the work is here, in step with the requests of the unit. What stays in msgs goes out afterwards. */
async function beforeWrite(api, msgs) {
  same(api); const want = patchesIn(msgs); if (!want.size) return true; const was = await write(api, want); if (was.size) { unit.undo.push(was); if (unit.undo.length > 20) unit.undo.shift(); } else api.toast?.(`The ${UNIT} has this already.`, 'info');
  if (Array.isArray(msgs)) msgs.splice(0, msgs.length, ...msgs.filter((m) => F.parse(m)?.what !== 'patch')); return true;
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced (${textFor(last)})? ${PAGE}`, 'Put back'))) return false;
    try { await write(api, last, false); } catch (err) { if (err?.cancelled) throw err; api.toast(err.message, 'warn', 10000); return false; } unit.undo.splice(unit.undo.indexOf(last), 1); api.g.emit?.('refresh'); return true;
  },
};
const TIME = 'This takes about 30 seconds: the unit takes only all patches together.', sendQuestion = (msgs) => { const w = patchesIn(msgs); return w.size ? { title: 'Store', ok: 'Store', text: `This replaces ${textFor(w)}. ${PAGE} ${TIME}`, more: 'The editor first reads all patches and keeps what it replaces in the Branch Library. If the transfer stops, the unit keeps its old patches.' } : null; };

// ------------------------------------------------------------------ translator
const FAMILY = 'zoom-g92tt', DELAY_MAX_MS = 1500, HZ = [160, 400, 800, 3200, 6400, 12000], BEATS = [1 / 8, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 2 / 3, 3 / 4, 1, 1.5, ...range(19, 2)], num = (v) => typeof v === 'number' && Number.isFinite(v);
const slotOf = (d, n, re, ch) => { const i = F.paramsOf(d, n, ch).findIndex((q) => re.test(P[q.id][0])); return i < 0 ? null : { f: i + 2, K: P[F.paramsOf(d, n, ch)[i].id][1] }; };
const part = (d, n, re, ch) => { const s = slotOf(d, n, re, ch); return s ? Math.min(1, F.field(d, n, s.f, ch) / numbersOf(s.K)) : undefined; };
function msOf(d, n) { const s = slotOf(d, n, /^Time$/); if (!s) return undefined; const v = F.field(d, n, s.f); return s.K.sync !== undefined && v > s.K.sync ? BEATS[v - s.K.sync - 1 + noteFrom(s.K)] * 60000 / (d[OFF.tempo] + 40) : s.K.ms !== undefined ? s.K.ms + v : s.K.from + s.K.step * v; }
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)), isDelay = (t) => /delay|echo|dly/i.test(t), isPitch = (t) => /pitch|H\.P\.S/i.test(t);
const LEVEL = /^(Mix|Balance|Amount|X-Fade)$/, KIND = [[/chorus|ensemble/i, 'Chorus'], [/flang/i, 'Flanger'], [/phase/i, 'Phaser'], [/tremolo|trem/i, 'Tremolo'], [/vibe/i, 'Vibrato'], [/step/i, 'Step'], [/ring/i, 'Ring modulator'], [/pitch|H\.P\.S/i, 'Pitch shift'], [/octave/i, 'Octave'], [/comb/i, 'Comb filter'], [/pan/i, 'Auto pan']], kindOf = (t) => KIND.find(([re]) => re.test(t))?.[1];
export function toCommon(data) {
  const d = F.fit(data), ch = F.channelOf(d), effects = {}, name = (n) => F.typesOf(n)[F.typeOf(d, n, ch)].name, on = (n) => F.isOn(d, n, ch), delay = (n) => defined({ type: name(n), time: Math.min(1, msOf(d, n) / DELAY_MAX_MS), feedback: part(d, n, /^Feedback$/), level: part(d, n, LEVEL) ?? 1 }), air = (n) => ({ type: 'Room', time: part(d, n, /^Size$/), level: part(d, n, LEVEL) ?? 1 }), move = (n) => defined({ type: kindOf(name(n)), rate: part(d, n, /rate$/i), depth: part(d, n, /^Depth$/), level: part(d, n, LEVEL) ?? 1 });
  if (on(1)) effects.compressor = defined({ type: name(1), threshold: part(d, 1, /^Threshold$/) ?? 1 - part(d, 1, /^Sensitivity$/), level: 1 });
  if (on(2)) { const t = name(2); if (/wah|vox|cry|resonance/i.test(t)) effects.wah = { type: /pedal|multi/i.test(t) ? 'Pedal wah' : 'Auto wah', level: 1 }; else if (kindOf(t)) effects.modulation = move(2); }
  if (on(5)) effects.distortion = { type: name(5), drive: part(d, 5, /^(Gain|Top)$/, ch), level: part(d, 5, /^Level$/, ch) };
  if (on(6)) effects.eq = { type: 'EQ', bands: HZ.map((hz, i) => ({ kind: i === 0 ? 'lowshelf' : i === 5 ? 'highshelf' : 'peak', hz, gain: F.field(d, 6, i + 2, ch) - 12 })) };
  if (on(8)) { const t = name(8); if (t === 'Air') effects.reverb = air(8); else if (isDelay(t)) effects.delay = delay(8); else if (kindOf(t)) { const e = move(8); effects.modulation ??= e; if (e.type === 'Chorus') effects.chorus = { ...e }; } }
  if (on(9)) { if (name(9) === 'Air') effects.reverb = air(9); else effects.delay = delay(9); }
  if (on(10)) { const t = name(10); if (isDelay(t)) effects.delay ??= delay(10); else if (t === 'AutoPan') effects.modulation ??= move(10); else if (part(d, 10, /^Decay$/) !== undefined) effects.reverb = { type: t, time: part(d, 10, /^Decay$/), level: part(d, 10, LEVEL) ?? 1 }; }
  return { model: 1, kind: 'effect', name: F.nameOf(d), effects, extra: { family: FAMILY, model: UNIT, data: Array.from(d), match: hashBytes(d) } };
}
const typeNamed = (n, name) => F.typesOf(n).findIndex((T) => T.name === name);
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Patch (exact)'); const d = F.fit(x.data); if (c.name && c.name !== F.nameOf(d)) F.setName(d, c.name); return { data: d, report: tidy(r) }; }
  const fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), d = F.initPatch(c?.name || (base ? F.nameOf(base) : 'Init')), ch = 0; for (const n of [5, 6]) for (const k of [0, 1]) F.setField(d, n, 0, 0, k);
  const use = (n, type, what) => { const t = Math.max(0, typeNamed(n, type)); if (F.typesOf(n).length > 1) F.setType(d, n, t, ch); F.setField(d, n, 0, 1, ch); r.approximated.push(`${what} → ${F.typesOf(n)[t].name}`); return n; }, put = (n, re, u) => { const s = slotOf(d, n, re, ch); if (s && num(u)) F.setField(d, n, s.f, clamp(u * numbersOf(s.K), 0, numbersOf(s.K)), ch); };
  const text = (e) => String(e?.type ?? ''), putDelay = (n, e) => { const s = slotOf(d, n, /^Time$/), top = s.K.ms + s.K.sync; if (num(e.time)) F.setField(d, n, s.f, clamp(e.time * DELAY_MAX_MS - s.K.ms, 0, s.K.sync)); if (e.time * DELAY_MAX_MS > top) r.dropped.push(`Delay time over ${top} ms`); put(n, /^Feedback$/, e.feedback); put(n, LEVEL, e.level); };
  const comp = live(fx.compressor), dist = live(fx.distortion), eq = live(fx.eq), wah = live(fx.wah), delay = live(fx.delay), reverb = live(fx.reverb), mod = live(fx.modulation) ?? live(fx.chorus);
  if (![comp, dist, eq, wah, delay, reverb, mod].some(Boolean)) r.dropped.push('No effect in the source sound: the patch has none');
  if (comp) { const lim = /limit/i.test(text(comp)); put(use(1, lim ? 'Limiter' : 'RackComp', 'Compressor'), /^Threshold$/, comp.threshold); }
  if (dist) { const t = text(dist), same = typeNamed(5, t), n = use(5, same >= 0 ? t : /fuzz/i.test(t) ? 'FuzzFace' : /over|od\b|tube|drive/i.test(t) ? 'OverDrive' : /crunch/i.test(t) ? 'MS Crunch' : /clean/i.test(t) ? 'FD Clean' : /high|heavy|metal/i.test(t) ? 'MetalZone' : 'DS-1', 'Distortion'); put(n, /^(Gain|Top)$/, dist.drive); put(n, /^Level$/, dist.level); }
  if (eq?.bands?.length) { F.setField(d, 6, 0, 1, ch); const g = HZ.map(() => 0); for (const b of eq.bands) if (num(b.gain) && b.hz > 0) { const i = HZ.reduce((k, hz, j) => (Math.abs(Math.log(hz / b.hz)) < Math.abs(Math.log(HZ[k] / b.hz)) ? j : k), 0); if (Math.abs(b.gain) > Math.abs(g[i])) g[i] = b.gain; } g.forEach((v, i) => F.setField(d, 6, i + 2, clamp(v + 12, 0, 24), ch)); r.mapped.push('EQ'); }
  if (wah) use(2, /pedal/i.test(text(wah)) ? 'PedalCry' : 'AutoWah', 'Wah');
  if (mod) {
    const t = mod === fx.chorus && !mod.type ? 'chorus' : text(mod), [n, name] = /ring/i.test(t) && !wah ? [2, 'RingModulate'] : /phas/i.test(t) && !wah ? [2, 'Phaser'] : /trem/i.test(t) && !wah ? [2, 'Tremolo'] : /octav/i.test(t) && !wah ? [2, 'Octave'] : /flang/i.test(t) ? [8, 'Flanger'] : /vibr|vibe/i.test(t) ? [8, 'Vibe'] : /step/i.test(t) ? [8, 'Step'] : /pitch|harm|shift/i.test(t) ? [8, 'PitchShift'] : /comb/i.test(t) ? [8, 'CombFilter'] : /pan/i.test(t) && !reverb ? [10, 'AutoPan'] : [8, 'Chorus'];
    use(n, name, 'Modulation'); put(n, /rate$/i, mod.rate); put(n, /^Depth$/, mod.depth); put(n, LEVEL, mod.level); if (isPitch(name)) r.dropped.push('Pitch interval');
  }
  if (delay) { const t = text(delay); putDelay(use(9, typeNamed(9, t) >= 0 && t !== 'Air' ? t : /ping|pan/i.test(t) ? 'PingPongDly' : /echo|tape/i.test(t) ? 'Echo' : 'Delay', 'Delay'), delay); }
  if (reverb) { const t = text(reverb), n = use(10, typeNamed(10, t) >= 0 && !isDelay(t) ? t : /spring/i.test(t) ? 'Spring' : /room/i.test(t) ? 'Room' : /early|gate|reverse/i.test(t) ? 'E/Reflection' : 'Hall', 'Reverb'); put(n, /^Decay$/, reverb.time); put(n, LEVEL, reverb.level); }
  for (const k of Object.keys(fx)) if (fx[k] && !['reverb', 'delay', 'modulation', 'chorus', 'distortion', 'compressor', 'eq', 'wah'].includes(k)) r.dropped.push(`Effect ${k}`); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the page
const nameIn = (ctx, b, i) => String(ctx?.names?.patch?.get?.(`${b}:${i}`) || '').trim();
/** A message of the unit applied to the patch shown: a value turned on its panel, or the whole patch after another type. */
function receive(raw, d) { if ((raw[0] & 0xf0) === 0xc0) { unit.behind = true; return null; } const m = F.parse(raw); if (m?.what === 'edit') { unit.behind = false; return F.fit(m.data); } if (m?.what !== 'value' || unit.behind) return null; const o = F.change(d, m.m, m.p, m.v); return o && !equal(o, d) ? o : null; }
const patchObject = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, init: () => F.initPatch(), params, cols: 5, sections: [{ key: 'fx', label: 'Effects' }, { key: 'pedals', label: 'Pedals' }, { key: 'auto', label: 'ARRM, functions' }], layout: LAYOUT, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon,
  sendParam: (p, _v, d) => { const all = unit.behind; unit.behind = false; return all ? whole(d) : p.out(d, p.get(d)); }, receive, name: F.nameOf, setName: F.setName,
  nameField: { length: F.NAME, get: F.nameOf, set: F.setName, chars: F.CHARS, help: 'Up to 8 letters, digits and signs', send: (d) => { unit.behind = false; return whole(d); } },
  note: 'Changes play at once and are not stored. The unit cannot send the patch that plays. Get from device brings the stored patch chosen here; the unit plays it when you send it or change a value. Then the page follows the knobs of the unit. After you choose another patch on the unit, press Send or open that patch here.',
  target: { label: 'Patch', title: 'The user patch for Read and for a file', options: (ctx) => range(USERS).map((i) => [i, `${placeText(i)}${nameIn(ctx, 0, i) ? ` ${nameIn(ctx, 0, i)}` : ''}`]), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: async (api) => { const d = F.fit(await readPatch(api, unit.target)); unit.behind = true; return d; }, toSyx: (d) => F.patchMessage(unit.target, F.fit(d)), fromSyx: (msgs) => { const m = msgs.map(F.parse).find((q) => q?.what === 'patch' || q?.what === 'edit'); return m ? F.fit(m.data) : null; },
  sendAll: { label: 'Send', title: 'Send the whole patch: heard, not stored', memory: false, build: (d) => { unit.behind = false; return [...whole(F.fit(d))]; } }, actions: [putBack],
  generator: fxGenerator({ params, layout: LAYOUT, alg: cards.filter((c) => c.M.types.length > 1).map((c) => `${c.key}Type`), label: 'Effect types' }),
  slots: {
    label: 'Patches', banks: [[0, 'User U, u'], [1, 'Preset A0-1 to A5-3']], count: (b) => (b ? PRESETS : USERS), slotLabel: (b, i) => placeText(b * USERS + i), name: F.nameOf, writable: (b) => b === 0, scanNote: (b) => `It takes about ${b ? 4 : 12} seconds. The sound does not change.`,
    note: (b) => (b ? 'Edit opens a preset here and plays it. The unit sends only the first 28 of its 100 presets.' : 'Edit opens a patch here and plays it. To store, open the page BulkDumpRx on the unit first.'),
    fetch: (api, b, i) => { if (!b) unit.target = i; return open(api, b * USERS + i); }, play: async (api, b, i) => { await open(api, b * USERS + i); }, fetchName: async (api, b, i) => F.nameOf(await readPatch(api, b * USERS + i)),
    scanBank: async (api, b, onName, stop) => { for (const i of range(b ? PRESETS : USERS)) { if (stop?.()) return; onName(i, F.nameOf(await readPatch(api, b * USERS + i))); } },
    store: (b, i, _ctx, d) => { if (b) throw new Error('The presets cannot be replaced.'); return [F.patchMessage(i, F.fit(d))]; }, stored: async (api, _b, i, d) => equal(unit.done.get(i), F.fit(d)) || equal(await readPatch(api, i), F.fit(d)),
    storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, b, i); return `Store "${F.nameOf(d)}" as patch ${placeText(i)}? It replaces ${was ? `"${was}"` : 'what is there'}. ${PAGE} ${TIME}`; },
  },
};

// ------------------------------------------------------------------ files and the definition
const moduleText = (m) => (m === 0 ? 'patch level' : m <= 10 ? F.moduleOf(m).name : m === 11 ? 'tempo, functions' : m === 12 ? 'name' : m === 13 ? 'ARRM' : m === 26 ? 'amp channel' : m < 26 ? `${PEDAL[Math.floor((m - 14) / 4)]}, target ${(m - 14) % 4 + 1}` : `module ${m}`);
function describe(raw) { const m = F.parse(raw); if (!m) return null; return { ask: () => `request: patch ${m.n < USERS + PRESETS ? placeText(m.n) : m.n}`, start: () => 'start of all patches', end: () => 'end of all patches', open: () => 'remote editing on', close: () => 'remote editing off', patch: () => `patch ${placeText(m.n)} "${F.nameOf(m.data)}"`, edit: () => `the patch that plays "${F.nameOf(m.data)}"`, value: () => `${moduleText(m.m)}, item ${m.p} = ${m.v}`, broken: () => 'damaged message', other: () => `message ${m.op.toString(16)}h` }[m.what]().replace(/^/, `${UNIT} `); }
const libraryItems = (msgs) => msgs.map((raw, i) => { const m = F.parse(raw), bytes = [Uint8Array.from(raw)]; return m?.what === 'patch' || m?.what === 'edit' ? { key: `p${m.n ?? 'e'}-${i}`, label: m.what === 'edit' ? 'Patch that plays' : `Patch ${placeText(m.n)}`, name: F.nameOf(m.data), object: 'patch', data: F.fit(m.data), msgs: bytes } : { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes }; });
/** Messages that must never go out: the update mode of the unit, and a patch number that would go over its settings. */
export function harmful(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x52 || raw[3] !== 0x42) return raw?.[0] === 0xff ? 'a reset message' : null; const op = raw[4]; if (op === 0x21) return raw[5] >= USERS ? `a patch with number ${raw[5]}: it could go over the settings of the unit` : null;
  return [0x11, 0x12, 0x1f, 0x28, 0x31, 0x50, 0x51].includes(op) ? null : 'a message for the software update: it can erase the unit';
}
const skipOnSend = (raw) => { if (harmful(raw)) return 'message(s) that can damage the unit'; const m = F.parse(raw); return m ? { ask: 'request(s)', start: 'start and end mark(s)', end: 'start and end mark(s)', close: 'start and end mark(s)', broken: 'message(s) that are damaged' }[m.what] ?? null : null; };
const dumpSpec = (g) => { const api = { g, get ctx() { return g.ctx; }, toast() {} }; return { text: 'The 100 user patches. It takes about 12 seconds. The sound does not change.', name: 'User patches', what: 'the 100 user patches', notes: `${UNIT}: the 100 user patches. Send it to put them back. The settings of the unit have no MIDI message.`,
  plan: () => range(USERS).map((n) => ({ label: `Patch ${placeText(n)}`, read: async () => { const d = await readPatch(api, n); g.setSlotName?.('patch', 0, n, F.nameOf(d)); return F.patchMessage(n, d); } })) }; };

// ------------------------------------------------------------------ simulator
const DEMO = ['Bright', 'Warm', 'Space', 'Heavy', 'Clean', 'Moving', 'Tight', 'Dream', 'Vintage', 'Wide'];
/** The demo unit's patches: types in turn, with the first values of the unit. */
export function demoPatch(n, preset = false) {
  const d = F.initPatch(`${DEMO[n % 10]}${n > 9 ? Math.floor(n / 10) + 1 : ''}`), k = n + (preset ? 37 : 0); for (const ch of [0, 1]) F.setType(d, 5, (7 * k + 11 * ch) % 44, ch);
  for (const [m, step] of [[1, 1], [2, 5], [8, 7], [9, 3], [10, 5]]) { F.setType(d, m, (step * k) % F.typesOf(m).length); F.setField(d, m, 0, +((k + m) % 3 !== 0)); } d[OFF.tempo] = 50 + (k * 7) % 90; d[OFF.channel] = k % 2; return d;
}
/** A unit for demo mode and the tests, by the rules of the unit's program. It is always ready to take all patches. */
export function simulate() {
  const st = { user: range(USERS).map((n) => demoPatch(n)), preset: range(PRESETS).map((n) => demoPatch(n, true)), edit: demoPatch(0), remote: false, dump: null, bank: 0 }, held = (n) => (n < USERS ? st.user[n] : st.preset[n - USERS]);
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x52, 0x42, 0, 0, 0, 0x31, 0x2e, 0x30, 0x38, 0xf7])];
      if (b[0] === 0xb0 && b[1] === 0) { st.bank = b[2] ? 1 : 0; return []; } if (b[0] === 0xc0) { const d = b[1] < USERS && held(st.bank * USERS + b[1]); if (d) st.edit = Uint8Array.from(d); return []; }
      const m = b[0] === 0xf0 ? F.parse(b) : null; if (!m) return []; if (m.what === 'ask') { const d = held(m.n); return d ? [F.patchMessage(m.n, d)] : []; }
      if (m.what === 'open' || m.what === 'close') { st.remote = m.what === 'open'; return []; } if (m.what === 'edit') { if (st.remote) st.edit = m.data; return []; } if (m.what === 'value') { if (st.remote) st.edit = F.change(st.edit, m.m, m.p, m.v) ?? st.edit; return []; }
      if (m.what === 'start') { st.dump = []; return [F.askPatch(0)]; } if (!st.dump) return []; if (m.what !== 'patch') { st.dump = null; return m.what === 'broken' ? [F.END] : []; }
      st.dump[m.n] = m.data; if (st.dump.length < USERS) return [F.askPatch(st.dump.length)]; st.user = st.dump; st.dump = null; return [F.END];
    },
  };
}

export const def = {
  unitSetup: [
    { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading and storing.', required: true, more: 'The USB port of the unit has audio only, no MIDI.' },
    { name: 'BulkDumpRx', value: 'Standing by', where: 'AMP SELECT/SYSTEM key, page 28/28 with the TYPE knob, then PAGE', need: 'storing.', more: 'The unit takes patches for its memory only here. After a store, press EXIT: the unit takes no changes and answers nothing while a system page is open.' },
    { name: 'PC Tx', value: 'On', where: 'AMP SELECT/SYSTEM key, then the TYPE knob', need: 'the editor to know that you chose another patch.', more: 'PC Rx On lets program changes choose patches. The editor does not need it.' },
  ],
  coverage: 'Edits every value of a patch live: ten effect modules, both amp channels, pedals, ARRM, tempo and foot switches. Reads the 100 user patches and 28 presets, stores user patches, follows the knobs of the unit. Its settings have no MIDI message. Software 1.08. Checked with the unit\'s own program in an emulator, not on hardware.',
  sysex: { manufacturer: [0x52], model: 0x42 }, identity: { family: [0x42, 0], model: [0, 0] }, keyboard: false, minGap: 2, gapAfter: (b) => ({ edit: 60, patch: 100, start: 100, value: 3 }[b[0] === 0xf0 ? F.parse(b)?.what : ''] ?? 0), describe, recognise: (raw) => ['patch', 'edit', 'value'].includes(F.parse(raw)?.what), isOwn: F.isOurs, isRequest: (raw) => F.parse(raw)?.what === 'ask',
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read all user patches and save them in the Branch Library', neverSend: harmful, skipOnSend, simulate, libraryItems, sendQuestion, beforeWrite, tidySend: (msgs) => { const w = patchesIn(msgs); return [...msgs.filter((m) => F.parse(m)?.what !== 'patch'), ...messagesOf(w)]; }, objects: [patchObject],
  midiNotes: [
    'SysEx F0 52 00 42 <type> <data> F7. The device number is always 0.',
    '11 <number> asks for a patch: 0-99 user, 100-127 the first 28 presets. The answer 21 has the 128 bytes as two halves each, then a CRC-32.',
    '50 switches remote editing on, 51 off. Only then the unit takes 31 and 28, and sends them for changes on its panel.',
    '31 <module> <item> <low> <high> sets one value. The unit ignores the values of a module that is off. 28 is the whole patch that plays.',
    'On the page BulkDumpRx: after 12 the unit asks for the patches 0 to 99 with 11. It keeps them only when all have arrived without a mistake, then sends 1F.',
    'Bank select 0 (user) or 1 (preset) and program changes 0-99 choose patches, controllers 64-95 can switch modules (settings of the unit). The unit ignores notes.',
    'Not sent by the editor: 01, 03, 05 and 07, which belong to the software update and can erase the unit.',
  ],
};
export default def;
export const _test = { unit, timing, by, cards, textOf, parser, patchesIn, beforeWrite, putBack, readPatch, readAll, transfer, write, open, dumpSpec, receive, msOf, patchObject };
