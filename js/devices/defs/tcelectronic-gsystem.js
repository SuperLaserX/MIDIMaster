// TC Electronic G-System (OS 4.5), effects and loop switcher for guitar; see docs/devices/tcelectronic-gsystem.md.
// tcelectronic-gsystem-common.js: messages, memory, simulator; -preset.js: controls, translator; -data.js: the values, from the OS.
import { partsDump } from '../generic/partsdump.js';
import * as X from './tcelectronic-gsystem-common.js';
import * as P from './tcelectronic-gsystem-preset.js';

const { FACTORY, L, NAME, PLACES, S, USERS, clampTo, equal, idOf, nameOf, parse, placeName, range, setName, setSetting, setting, tidyPreset } = X, { ONOFF, clock, opts } = P;
const UNIT = 'G-System', EMPTY = '(empty)', unit = { target: 0, undo: [], settings: null, follow: false, g: null, asking: false, again: false, touched: false, timer: null }; let session;
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; unit.undo = []; unit.settings = null; clock.tempo = 500; stopFollowing(); } }, flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
const NO_ANSWER = `No answer. Connect both MIDI cables. On the ${UNIT}, compare the SysEx ID with the device ID here.`, placeText = (n) => `${n < FACTORY ? 'Factory' : 'User'} ${placeName(n)}`;

// ------------------------------------------------------------------ reading
/** The message that ok() takes, asked for up to three times: the unit does not answer the first request for the settings after a store. */
async function asked(api, msg, ok, timeout) { for (let k = 0; k < 3; k++) { try { const r = await api.g.client.request(msg, { match: (_m, raw) => !!ok(raw), timeout }); return ok(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } } throw new Error(NO_ANSWER); }
/** Preset n: 0-99 factory, then the user places. null: this user place is empty. */
async function readPreset(api, n) { same(api.ctx); const m = await asked(api, X.request(idOf(api.ctx), n), (raw) => { if (X.isEmpty(raw, n)) return { empty: true }; const r = parse(raw); return r?.what === 'preset' && r.n === n ? r : null; }, 2000); return m.empty ? null : m.data; }
/** The settings, with the preset in use behind them. */
async function readSettings(api) { same(api.ctx); const m = await asked(api, X.settingsRequest(idOf(api.ctx)), (raw) => { const r = parse(raw); return r?.what === 'settings' ? r : null; }, 2500); unit.settings = m.data; clock.tempo = X.tempoOf(m.data); return Uint8Array.from(m.data); }
const live = (ctx, d) => { unit.touched = true; return X.liveMessages(idOf(ctx), d, clock.tempo); }, keyed = (msgs, key) => Object.assign(msgs, { sendKey: key });
/** Opens a preset here and plays it. */
async function open(api, n) { if (!unit.settings) await readSettings(api); const d = await readPreset(api, n); if (!d) throw new Error(`${placeText(n)} is empty.`); for (const m of live(api.ctx, d)) await api.g.client.send(m); return tidyPreset(d); }

// ------------------------------------------------------------------ following the unit
// In Editor Mode the unit reports each change at its switches and encoders, and a program change when a preset key loads one. The report has one value, and the
// unit works out others from it: so a report makes the page ask for the whole preset in use. An answer that is older than a change made here does not count.
// The unit leaves some requests without an answer: the page asks up to three times.
const WAIT = 2000; function stopFollowing() { clearTimeout(unit.timer); Object.assign(unit, { follow: false, asking: false, again: false, touched: false, timer: null }); }
function askNow(tries) { if (!unit.follow || !unit.g) return; Object.assign(unit, { asking: true, again: false, touched: false }); Promise.resolve(unit.g.client.send(X.settingsRequest(idOf(unit.g.ctx)))).catch(() => {}); clearTimeout(unit.timer); unit.timer = setTimeout(() => { if (tries > 1) askNow(tries - 1); else unit.asking = false; }, WAIT); }
function askSoon(delay) { if (unit.asking) { unit.again = true; return; } clearTimeout(unit.timer); unit.timer = setTimeout(() => askNow(3), delay); }
function followed(raw) {
  const m = parse(raw), answer = m?.what === 'settings'; if (!unit.follow) return answer ? X.presetInUse(m.data) : null; if (m?.what === 'write') askSoon(150); else if ((raw[0] & 0xf0) === 0xc0) askSoon(400); if (!answer) return null;
  clearTimeout(unit.timer); const old = unit.touched || unit.again; unit.asking = false; if (old) { askSoon(150); return null; } return X.presetInUse(m.data);
}
async function setFollow(api, on) {
  const text = on ? 'The page then shows what you change at the switches and encoders. While it is on, the unit ignores program changes from MIDI. It ends with "Stop following", or when you switch the unit off.' : ''; if (on && !(await api.confirm('Follow the unit', text, 'Follow'))) return false;
  same(api.ctx); await api.g.client.send(X.editorMode(idOf(api.ctx), on)); stopFollowing(); if (on) { Object.assign(unit, { follow: true, g: api.g }); askSoon(100); } api.toast(on ? 'The page follows the unit.' : 'The page does not follow the unit now.', 'good'); api.g.emit?.('refresh'); return true;
}
const followOn = { label: 'Follow the unit', sends: true, title: 'Show here what you change on the unit', available: () => !unit.follow, run: (api) => setFollow(api, true) }, followOff = { label: 'Stop following', sends: true, title: 'The unit stops reporting its changes', available: () => unit.follow, run: (api) => setFollow(api, false) };

// ------------------------------------------------------------------ storing, the backup, Put back
/** What it takes to store a preset: the unit takes it over only in Editor Mode. The mode stays on while the page follows the unit. */
const storeMessages = (id, n, d) => [X.editorMode(id, true), X.presetMessage(id, n, tidyPreset(d)), ...(unit.follow ? [] : [X.editorMode(id, false)])];
/** Words that belong to the unit: the preset in use, the encoders, the calibration of the pedals, the tuner. */
const OWN = { 5: (i) => i < 3 || i >= S.edited, 1: (i) => !Object.values(L).includes(i) || i === L.tuner, 13: (i) => i !== 58 };
/** Settings for this unit: what belongs to the unit itself stays as it is there. */
const forUnit = (d, now) => { const out = Uint8Array.from(now); for (const [obj, [, n]] of Object.entries(X.PART)) range(n).forEach((i) => { if (!OWN[obj](i)) setSetting(out, obj, i, setting(d, obj, i)); }); return out; };
/** The messages that write settings: only what is different from `now`, or all of them. They work at once. */
export function settingWrites(id, d, now = null) {
  const out = []; for (const obj of [1, 5, 13]) { let run = null; range(X.PART[obj][1]).forEach((i) => { const v = setting(d, obj, i); if (OWN[obj](i) || (now && v === setting(now, obj, i))) { run = null; return; } if (!run || run.values.length > 31 || (obj === 1 && i === L.headroom) /* its limit comes from the loop level: that must be there first */) out.push(run = { obj, at: i, values: [] }); run.values.push(v); }); }
  return out.map((w) => X.write(id, w.obj, w.at, w.values));
}
const isSetting = (m) => m.what === 'write' && ((m.obj === 5 && !OWN[5](m.at)) || (m.obj === 13 && m.at === 58) || (m.obj === 1 && m.at !== X.EDITOR && !OWN[1](m.at)));
/** What messages write into the memory: [{n, data | gone}], n null: the settings. */
function writes(msgs) { const w = new Map(); for (const m of msgs.map(parse)) { if (m?.what === 'preset' && m.n >= FACTORY) w.set(m.n, { n: m.n, data: m.data }); else if (m?.what === 'delete') w.set(m.n, { n: m.n, gone: true }); else if (m && (m.what === 'settings' || isSetting(m))) w.set(null, { n: null }); } return [...w.values()]; }
const textFor = (w) => { const p = w.filter((x) => x.n !== null); return [p.length === 1 ? `user preset ${placeName(p[0].n)}` : p.length ? `${p.length} user presets` : '', p.length < w.length ? 'the settings' : ''].filter(Boolean).join(' and '); };
/** Before a write: read what it replaces, into the Branch Library and for "Put back". */
async function beforeWrite(api, msgs) {
  const w = writes(msgs), id = idOf(api.ctx), undo = [], empty = []; let old = null; if (!w.length) return true; for (const { n } of w) { if (n === null) old = await readSettings(api); else { const d = await readPreset(api, n); if (d) undo.push({ n, d }); else empty.push(n); } }
  const kept = [...undo.map(({ n, d }) => X.presetMessage(id, n, d)), ...(old ? [X.settingsMessage(id, old)] : [])]; if (kept.length && api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(kept), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
  unit.undo.push({ undo, empty, old }); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
/** Read back what was stored; what is different is stored once more. */
async function afterSend(api, msgs) {
  const lost = [], unread = [], id = idOf(api.ctx), sent = settingValues(msgs); for (const q of writes(msgs)) {
    const label = q.n === null ? 'Settings' : placeText(q.n), good = async () => { if (q.n === null) { const now = await readSettings(api); return sent.every(([obj, i, v]) => setting(now, obj, i) === v); } const d = await readPreset(api, q.n); return q.gone ? !d : !!d && equal(d, tidyPreset(q.data)); };
    try { if (await good()) continue; if (q.data) for (const m of storeMessages(id, q.n, q.data)) await api.g.client.send(m); if (!q.data || !(await good())) lost.push(label); } catch (err) { if (err?.cancelled) throw err; unread.push(label); break; }
  } return { lost, unread };
}
const settingValues = (msgs) => [...new Map(msgs.map(parse).filter((m) => m && isSetting(m)).flatMap((m) => m.values.map((v, i) => [`${m.obj}.${m.at + i}`, [m.obj, m.at + i, v]]))).values()];
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1), id = idOf(api.ctx); if (!last) return false; const what = textFor([...last.undo, ...(last.old ? [{ n: null }] : [])]), gone = last.empty.length ? ` ${last.empty.map(placeName).join(', ')} ${last.empty.length > 1 ? 'were' : 'was'} empty: the preset${last.empty.length > 1 ? 's' : ''} there will be deleted.` : '';
    if (!(await api.confirm('Put back', `${what ? `Write back what the last store replaced: ${what}?` : 'Undo the last store?'}${gone}`, 'Put back'))) return false;
    const msgs = [...last.undo.flatMap(({ n, d }) => storeMessages(id, n, d)), ...last.empty.map((n) => X.deleteMessage(id, n)), ...(last.old ? settingWrites(id, last.old, await readSettings(api)) : [])]; for (const m of msgs) await api.g.client.send(m);
    unit.undo.splice(unit.undo.indexOf(last), 1); const r = await afterSend(api, msgs), bad = [...r.lost, ...r.unread]; if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
const nameIn = (ctx, bank, i) => String(ctx?.names?.preset?.get?.(`${bank}:${i}`) || '').trim(), place = (b, i) => b * FACTORY + i, count = (b) => (b ? USERS : FACTORY), store = (i, ctx, d) => storeMessages(idOf(ctx), FACTORY + i, d);
/** One change of a stored preset without its sound: a new name, or away with it. */
async function change(api, title, text, ok, build, done) {
  const n = FACTORY + unit.target, was = await readPreset(api, n); if (!was) { api.toast(`${placeText(n)} is empty.`, 'info'); return false; } if (!(await api.confirm(title, text(was, placeName(n)), ok))) return false;
  const msgs = build(idOf(api.ctx), n, was); if (!(await beforeWrite(api, msgs))) return false; for (const m of msgs) await api.g.client.send(m); const r = await afterSend(api, msgs); if (r.lost.length || r.unread.length) { api.toast(`The unit did not do it: ${placeText(n)}.`, 'warn', 8000); return false; } done(api, n); api.g.emit?.('refresh'); return true;
}
const setSlotName = (api, n, t) => api.g.setSlotName?.('preset', 1, n - FACTORY, t);
const rename = { label: 'Store only the name', sends: true, title: 'Give the user preset chosen beside "Preset" the name of this one; its sound stays', run: (api) => change(api, 'Store only the name', (was, p) => `Rename user preset ${p} from "${nameOf(was)}" to "${nameOf(api.data)}"? Its sound stays.`, 'Rename', (id, n, was) => storeMessages(id, n, setName(Uint8Array.from(was), nameOf(api.data))), (a, n) => { setSlotName(a, n, nameOf(api.data)); a.toast('Renamed.', 'good'); }) };
const remove = { label: 'Delete', sends: true, title: 'Empty the user preset chosen beside "Preset"', run: (api) => change(api, 'Delete a preset', (was, p) => `Delete user preset ${p}, "${nameOf(was)}"? The place is empty then. "Put back" brings it back.`, 'Delete', (id, n) => [X.deleteMessage(id, n)], (a, n) => { setSlotName(a, n, EMPTY); a.toast('Deleted.', 'good'); }) };

// ------------------------------------------------------------------ the pages
function changed(p, d, ctx) {
  const id = idOf(ctx), at = p.live; if (at.whole) return keyed([X.wholeMessage(id, d, at.whole)], p.key); if (at.cc) return keyed([X.ccMessage(id, d)], 'cc'); if (at.m !== undefined) return keyed([X.modifierMessage(id, d, at.m)], `m${at.m}`);
  return at.i === undefined ? keyed(X.blockMessages(id, d, at.k, clock.tempo, /\.type$/.test(p.key)), `${at.k}:${/\.type$/.test(p.key) ? 'type' : 'all'}`) : keyed(X.valueMessages(id, d, at.k, at.i), p.key);
}
const card = (group) => ({ group }), wide = (group) => ({ group, wide: true }), MOVED = ['flt', 'cmp', 'mod', 'pit', 'dly', 'rev'].map((k) => `${P.BLOCK_NAMES[k]} moved by`);
const presetObject = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: X.SIZE, init: () => X.initPreset(), params: P.presetParams, cols: 4, sections: P.SECTIONS, category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon,
  layout: [card('Preset'), card('Boost'), card('Loops'), card('Relay jacks'), wide('MIDI CC switches'), card('Compressor'), card('Noise gate'), wide('Equalizer'), wide('Filter'), wide('Modulation'), wide('Pitch'), wide('Delay'), wide('Reverb'), ...MOVED.map(wide)],
  groupInfo: { Equalizer: { eq: { range: 12, qv: (_v, _k, t) => 1 / (2 * Math.sinh((Math.LN2 / 2) * Number.parseFloat(t))), bands: [1, 2, 3].map((n) => ({ type: 'peak', freq: `eq.band${n}frequency`, gain: `eq.band${n}gain`, q: `eq.band${n}width`, on: 'eq.on', label: `Band ${n}` })) } }, 'MIDI CC switches': { note: 'The state of the switches that send a controller.' }, [MOVED[0]]: { note: 'A pedal or an encoder can move each value.' } },
  sendParam: (p, _v, d, ctx) => { unit.touched = true; return changed(p, d, ctx); }, name: nameOf, setName, nameField: { length: NAME, get: (d) => nameOf(d), set: setName, help: 'Up to 20 characters', send: (d, ctx) => { unit.touched = true; return keyed([X.nameMessage(idOf(ctx), d)], 'name'); } },
  note: 'Changes play at once and are not stored. Store keeps them. After a change on the unit, press Get from device, or let the page follow the unit.', target: { label: 'Preset', title: 'The user preset for Send as a file, Store only the name, and Delete', options: (ctx) => range(USERS).map((i) => { const t = nameIn(ctx, 1, i); return [i, `${placeName(FACTORY + i)}${t && t !== EMPTY ? ` ${t}` : ''}`]; }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: async (api) => X.presetInUse(await readSettings(api)), receive: followed,
  toSyx: (d, ctx) => X.presetMessage(idOf(ctx), FACTORY + unit.target, tidyPreset(d)), fromSyx: (msgs) => { const m = msgs.map(parse).find((x) => x?.what === 'preset'); return m ? tidyPreset(m.data) : null; },
  sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => live(ctx, d) }, actions: [putBack, followOn, followOff, rename, remove],
  slots: {
    label: 'Presets', banks: [[0, 'Factory'], [1, 'User']], count, slotLabel: (b, i) => placeName(place(b, i)), name: nameOf, writable: (b) => b === 1, scanNote: (b) => `It takes about ${b ? 'a minute' : '40 seconds'}. The sound does not change.`,
    note: (b) => (b ? 'Edit opens a preset here and plays it.' : 'Edit opens a preset here and plays it. The unit cannot store factory presets.'),
    fetch: (api, b, i) => { if (b) unit.target = i; return open(api, place(b, i)); }, play: async (api, b, i) => { await open(api, place(b, i)); }, fetchName: async (api, b, i) => { const d = await readPreset(api, place(b, i)); return d ? nameOf(d) : EMPTY; },
    scanBank: async (api, b, onName, stop) => { for (const i of range(count(b))) { if (stop?.()) return; const d = await readPreset(api, place(b, i)); onName(i, d ? nameOf(d) : EMPTY); } },
    store: (_b, i, ctx, d) => store(i, ctx, d), stored: async (api, _b, i, d) => { const r = await afterSend(api, store(i, api.ctx, d)); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
    storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, b, i); return `Store "${nameOf(d)}" as user preset ${placeName(place(1, i))}?${was === EMPTY ? ' The place is empty.' : ` It replaces ${was ? `"${was}"` : 'what is there'}.`}`; },
  },
};

// ------------------------------------------------------------------ the settings
const params = [], HIDDEN = 'The unit has no menu for this value', db = (min, max) => ({ min, max, ...(min < 0 ? { signed: true } : {}), format: (v) => `${v} dB` });
const add = (section, group, obj, at, key, label, more) => { const lo = more.options ? more.options[0][0] : more.min, hi = more.options ? more.options.at(-1)[0] : more.max; params.push({ key, label, section, group, get: (d) => clampTo(setting(d, obj, at), lo, hi), set: (d, v) => setSetting(d, obj, at, v), ...more }); };
const level = (at, ...a) => add('unit', 'Levels', 1, at, ...a), lock = (at, ...a) => add('unit', 'Locks', 1, at, ...a), use = (at, ...a) => add('unit', 'Tempo, tuner and display', 5, at, ...a), pedal = (at, ...a) => add('unit', 'Pedals', 5, at, ...a), midi = (at, ...a) => add('midi', 'MIDI', 5, at, ...a);
const roomFor = (d) => Math.min(6, 12 - clampTo(setting(d, 1, L.loopLevel), 0, 10));
level(L.input, 'input', 'Input', { options: opts(['Rear', 'Front']), help: HIDDEN }); level(L.inputGain, 'inputGain', 'Input gain', db(-8, 18)); level(L.loopLevel, 'loopLevel', 'Loop level', { ...db(0, 10), relayout: true, set: (d, v) => { setSetting(d, 1, L.loopLevel, v); setSetting(d, 1, L.headroom, Math.min(setting(d, 1, L.headroom), roomFor(d))); } });
level(L.headroom, 'headroom', 'Loop headroom', { ...db(2, 6), get: (d) => clampTo(setting(d, 1, L.headroom), 2, roomFor(d)), set: (d, v) => setSetting(d, 1, L.headroom, clampTo(v, 2, roomFor(d))), dynamic: (d) => ({ max: roomFor(d) }), help: 'A high loop level leaves less room: 2 dB at 10 dB' });
level(L.volume, 'volume', 'Volume', db(-100, 0)); level(L.volumePos, 'volumePos', 'Volume position', { options: opts(['Input', 'Output']), help: 'Input: before the effects, so repeats and reverb ring out. Output: after all effects' }); level(L.output, 'output', 'Output level', db(-100, 0)); level(L.boostMost, 'boostMost', 'Boost max', { ...db(0, 10), help: 'The highest boost level of all presets' }); add('unit', 'Levels', 5, S.killDry, 'killDry', 'Kill dry', { ...ONOFF, help: 'Takes the dry signal away' });
lock(L.routingLock, 'routingLock', 'Routing lock', ONOFF); lock(L.boostLock, 'boostLock', 'Boost lock', ONOFF); lock(L.eqLock, 'eqLock', 'EQ lock', ONOFF); lock(L.insertLock, 'insertLock', 'Insert lock', ONOFF); lock(L.relayLock, 'relayLock', 'Relay lock', ONOFF); lock(L.factoryLock, 'factoryLock', 'Factory bank lock', { ...ONOFF, help: 'Bank up and down leave out the factory presets' });
use(S.tapMaster, 'tapMaster', 'Delay time at a preset change', { options: opts(['The time of the preset', 'The tapped tempo']), help: 'The unit calls it Tap Master: Preset or Global' }); use(S.tempo, 'tempo', 'Tap tempo', { min: 200, max: 2000, format: (v) => `${v} ms (${Math.round(60000 / v)} BPM)`, parse: (t) => (/bpm/i.test(t) && !/ms/i.test(t) ? Math.round(60000 / Number.parseFloat(t)) : Number.parseFloat(t)), help: 'The time of one beat. It also sets the times and speeds of the preset in use that have a note length. You can type BPM' });
use(S.tunerOut, 'tunerOut', 'Tuner output', { options: opts(['Mute', 'On']) }); use(S.tunerMode, 'tunerMode', 'Tuner display', { options: opts(['Bar', 'Strobe']) }); use(S.tunerRef, 'tunerRef', 'Tuner reference', { min: 420, max: 460, format: (v) => `${v} Hz` }); use(S.angle, 'angle', 'View angle', { min: 0, max: 127 });
const PEDAL = { options: opts(['Off', 'Switch, while held', 'Switch, on and off', 'Expression pedal', 'Volume pedal']) }; ['GFX-1 volume input', 'GFX-1 expression input', 'Controller volume input', 'Controller expression input'].forEach((t, i) => pedal(S.pedals + i, `pedal${i + 1}`, t, PEDAL));
const MASTER = { options: opts(['The value of the preset', 'The position of the pedal']) }; pedal(S.volMaster, 'volMaster', 'Volume at a preset change', MASTER); pedal(S.expMaster, 'expMaster', 'Expression at a preset change', MASTER);
const VOL = 58, points = (d) => { const x = setting(d, 13, VOL) & 0xffffff, w = (x & 7) > 5 || x >> 17 > 100 ? 0xc8c800 : x; return [w & 7, w >> 3 & 127, w >> 10 & 127, w >> 17]; }, setPoint = (d, j, v) => { const p = points(d); p[j] = v; setSetting(d, 13, VOL, p[0] | p[1] << 3 | p[2] << 10 | p[3] << 17); };
params.push({ key: 'volSource', label: 'Volume moved by', section: 'unit', group: 'Pedals', options: opts(['None', 'Volume pedal', 'Expression pedal', 'Encoder A', 'Encoder B', 'Encoder C']), relayout: true, get: (d) => points(d)[0], set: (d, v) => setPoint(d, 0, v) }); ['lowest', 'middle', 'highest'].forEach((t, j) => params.push({ key: `vol.${t}`, label: `Volume, ${t}`, section: 'unit', group: 'Pedals', min: 0, max: 100, format: (v) => `${v}%`, get: (d) => Math.min(100, points(d)[1 + j]), set: (d, v) => setPoint(d, 1 + j, clampTo(v, 0, 100)), dynamic: (d) => (points(d)[0] ? {} : { hidden: true }) }));
const CC = { control: 'list', options: range(120).map((i) => [i, `CC ${i}`]) };
midi(S.channel, 'channel', 'MIDI channel', { options: opts(['Off', ...range(16).map((i) => String(i + 1)), 'Omni']) }); midi(S.id, 'id', 'SysEx ID', { control: 'list', options: range(127).map((v) => [v, String(v)]), help: 'The unit also takes messages for 0 and 127' }); midi(S.pcIn, 'pcIn', 'Receive program changes', ONOFF); midi(S.pcOut, 'pcOut', 'Send program changes', { options: opts(['Off', 'With bank select', 'From the program map']), relayout: true }); midi(S.tapCC, 'tapCC', 'Tap controller', { ...CC, help: 'Each change to 64 or more, or to less, is a tap: use a pedal that sends one value per press' }); ['A', 'B', 'C'].forEach((x, i) => midi(S.encoders + i, `encoder${x}`, `Encoder ${x} controller`, CC));
range(USERS).forEach((i) => add('map', 'Program change that a user preset sends', 5, S.map + i, `map${i}`, placeName(FACTORY + i), { control: 'list', options: [[-1, 'None'], ...range(128).map((n) => [n, String(n + 1)])], dynamic: (_d, ctx) => { const t = nameIn(ctx, 1, i); return t && t !== EMPTY ? { label: `${placeName(FACTORY + i)} ${t}` } : {}; } }));
/** Functions of the switches, in the order of the OS. 20-22 (Edit, bank up and down) are fixed on #6, #7 and #13. */
const KINDS = ['None', 'Filter', 'Compressor', 'Loop 1', 'Loop 2', 'Loop 3', 'Loop 4', 'Insert', 'Relay', 'Noise gate', 'Boost', 'Modulation', 'Pitch', 'Delay', 'Reverb', 'Equalizer', 'Preset', 'Tap tempo', 'Tuner', 'MIDI CC'], SWITCHES = range(18).filter((i) => ![5, 6, 12].includes(i)), PRESET = 16, CONTROL = 19;
const BANKS = [[0, 'The bank in use'], ...range(20).map((i) => [i + 1, `Factory ${i < 10 ? 'A' : 'B'}${i % 10}`]), ...range(40).map((i) => [i + 21, `User ${String(i).padStart(2, '0')}`])];
SWITCHES.forEach((i) => {
  const at = S.switches + i, base = { section: 'switches', group: `Switch #${i + 1}` }, part = (d) => { const w = setting(d, 5, at); return [w & 255, w >> 8 & 255, w >> 16 & 255]; }, put = (d, j, v) => { const w = part(d); w[j] = v; setSetting(d, 5, at, X.switchWord(...w)); }, kind = (d) => Math.min(part(d)[0], CONTROL), only = (f) => ({ dynamic: (d) => (f(kind(d)) ? {} : { hidden: true }) });
  params.push({ key: `sw${i + 1}`, label: 'Function', ...base, options: opts(KINDS), relayout: true, get: kind, set: (d, v) => setSetting(d, 5, at, X.switchWord(v, 0, 0)) }, { key: `sw${i + 1}.press`, label: 'Press', ...base, options: opts(['On and off', 'On while held']), get: (d) => Math.min(part(d)[1], 1), set: (d, v) => put(d, 1, v), ...only((k) => k && ![PRESET, 17].includes(k)) },
    { key: `sw${i + 1}.bank`, label: 'Bank', ...base, control: 'list', options: BANKS, get: (d) => Math.min(part(d)[1], 60), set: (d, v) => put(d, 1, v), ...only((k) => k === PRESET) }, { key: `sw${i + 1}.preset`, label: 'Preset', ...base, options: range(5).map((n) => [n, String(n + 1)]), get: (d) => Math.min(part(d)[2], 4), set: (d, v) => put(d, 2, v), ...only((k) => k === PRESET) }, { key: `sw${i + 1}.cc`, label: 'Controller', ...base, ...CC, get: (d) => Math.min(part(d)[2], 119), set: (d, v) => put(d, 2, v), ...only((k) => k === CONTROL) });
});
async function sendSettings(api) {
  same(api.ctx); if (!unit.settings) { api.toast('Read the settings first (Get from device), so that you change only what you want.', 'warn', 8000); return false; }
  const id = idOf(api.ctx), now = await readSettings(api), msgs = settingWrites(id, api.data, now); if (!msgs.length) { api.toast('Nothing is different from the unit.', 'info'); return true; }
  if (!(await api.confirm('Send the settings', `Write the changed settings into the ${UNIT}? They work at once. The presets stay as they are.`, 'Send')) || !(await beforeWrite(api, msgs))) return false; for (const m of msgs) await api.g.client.send(m);
  const r = await afterSend(api, msgs); if (r.lost.length || r.unread.length) { api.toast('The unit did not take all settings. Press Get from device to see what it has.', 'warn', 8000); return false; } api.toast('Settings sent. Leave the unit on for 10 seconds: it saves them then.', 'good', 8000); api.g.emit?.('refresh'); return true;
}
const settingsObject = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: X.SETTINGS_SIZE, notLive: true, mainlib: false, generator: false, fetchOnOpen: false, autoLoad: false, namesFrom: ['preset'], init: () => X.initSettings(), params, cols: 4,
  sections: [{ key: 'unit', label: 'Unit' }, { key: 'switches', label: 'Switches', rows: { match: /^Switch #/, title: 'Switches', head: 'Switch' } }, { key: 'midi', label: 'MIDI' }, { key: 'map', label: 'Program map' }], layout: [...['Levels', 'Locks', 'Tempo, tuner and display', 'Pedals'].map(wide), ...SWITCHES.map((i) => card(`Switch #${i + 1}`)), ...['MIDI', 'Program change that a user preset sends'].map(wide)],
  groupInfo: { 'Switch #1': { note: '#6, #7 and #13 are fixed: Edit, bank up, bank down.' }, 'Program change that a user preset sends': { note: 'For Send program changes: From the program map.' } },
  note: 'Changes stay here until you send them.', warning: (ctx) => { same(ctx); return unit.settings ? null : 'These are not the settings of your unit yet. Press Get from device.'; }, fetch: readSettings,
  toSyx: (d, ctx) => X.settingsMessage(idOf(ctx), Uint8Array.from(d)), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'settings')?.data ?? null, actions: [{ label: `Send to the ${UNIT}`, sends: true, title: 'Write the changed settings', run: sendSettings }, putBack],
};

// ------------------------------------------------------------------ files and the definition
function describe(raw) { const m = parse(raw); if (!m) return null; return { ask: `${UNIT} request: ${m.all ? 'presets' : `preset ${m.n}`}`, askSettings: `${UNIT} request: settings`, read: `${UNIT} request: values`, preset: `${UNIT} ${m.n < FACTORY ? 'factory' : 'user'} preset ${placeName(m.n ?? 0)} "${m.what === 'preset' ? nameOf(m.data) : ''}"`, settings: `${UNIT} settings`, write: `${UNIT} change of a value`, keep: `${UNIT} store of the sound in use`, delete: `${UNIT} delete`, empty: `${UNIT}: empty place`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} message ${m.op?.toString(16)}h`; }
const libraryItems = (msgs) => msgs.map((raw, i) => { const m = parse(raw), bytes = [Uint8Array.from(raw)]; if (m?.what === 'preset') return { key: `p${m.n}-${i}`, label: placeText(m.n), name: nameOf(m.data), object: 'preset', data: tidyPreset(m.data), msgs: bytes }; if (m?.what === 'settings') return { key: `s${i}`, label: 'Settings', name: '', object: 'settings', data: m.data, msgs: bytes }; return { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes }; });
const sendQuestion = (msgs) => { const w = writes(msgs); return w.length ? { title: 'Store', ok: 'Send', text: `This replaces ${textFor(w)}.`, more: `The editor reads what is replaced first and keeps it in the Branch Library.${w.some((x) => x.n === null) ? ' The settings work at once, also the MIDI channel and the SysEx ID. The calibration of the pedals stays as it is.' : ''}` } : null; };
const dumpSpec = (g) => ({
  text: `${FACTORY} factory presets, all user presets and the settings. It takes about two minutes. The sound does not change.`, name: 'Everything', what: 'all presets and the settings', notes: `${UNIT}: all presets and the settings. Send it to put the user presets and the settings back; the unit does not store factory presets.`,
  plan: () => [...range(PLACES).map((n) => ({ label: placeText(n), read: async () => { const d = await readPreset({ g, ctx: g.ctx }, n), bank = +(n >= FACTORY); g.setSlotName?.('preset', bank, n - bank * FACTORY, d ? nameOf(d) : EMPTY); return d && X.presetMessage(idOf(g.ctx), n, d); } })), { label: 'Settings', read: async () => X.settingsMessage(idOf(g.ctx), await readSettings({ g, ctx: g.ctx })) }],
});
const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
/** Messages that never leave from a file. The unit clears its whole user bank for a delete from place 300 up, and its answer for an empty place looks like a delete. */
function refused(raw) {
  const m = parse(raw); if (!m || ['ask', 'askSettings', 'read'].includes(m.what)) return null; if (m.what === 'preset') return m.n < FACTORY ? 'factory preset(s), which the unit does not store' : null; if (m.what === 'settings') return 'settings that could not be read';
  if (m.what === 'write') return (m.obj === 13 && m.at < 20) ? 'calibration(s) of the pedals' : null; return { broken: 'message(s) that are damaged', empty: 'note(s) about empty places', delete: 'message(s) that delete presets', keep: 'message(s) that store the sound in use' }[m.what] ?? 'message(s) of an unknown kind, or of an update';
}
/** A preset needs Editor Mode around it; settings go as the values that are different. */
function rewriteOnSend(raw, ctx) { const m = parse(raw), id = idOf(ctx); if (m?.what === 'preset' && m.n >= FACTORY) return storeMessages(id, m.n, m.data); if (m?.what !== 'settings') return null; same(ctx); const w = settingWrites(id, m.data, unit.settings); return w.length ? w : settingWrites(id, m.data); }
/** The unit loses the message after a new type when it comes at once. */
const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return !m ? 0 : m.what === 'preset' || m.what === 'delete' ? 300 : m.what === 'write' && m.obj === 1 && m.at === X.EDITOR ? 30 : X.isType(m) ? 40 : 0; };

export const M = { UNIT, EMPTY, unit, setFollow, dumpSpec, readPreset, readSettings, forUnit, writes, beforeWrite, afterSend, putBack, rename, remove, sendSettings, live, storeMessages, rewriteOnSend, refused, describe, libraryItems, sendQuestion, gapAfter, presetObject, settingsObject };
export const def = {
  unitSetup: [
    { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
  ],
  coverage: `Edits every value of a preset, with the pedals, the switches and the settings. A change of a preset plays at once. Reads all ${PLACES} presets, stores, renames and deletes the ${USERS} user presets and loads files. OS 4.5. Checked with the unit's own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x20, 0x1f], model: X.MODEL, deviceIdDefault: 0 }, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => ['ask', 'askSettings', 'read'].includes(parse(raw)?.what),
  missingParts, completeDump, completeDumpTitle: 'Read all presets and the settings and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate: X.simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [presetObject, settingsObject],
  midiNotes: [
    'SysEx F0 00 20 1F <SysEx ID> 55 <type> <data> F7, numbers with the high 7 bits first. Request 45 01 <number>: 0-99 factory, 100-299 user. The answer is type 20 01: number, 516 bytes as two nibbles each, their sum. For an empty place it is type 28.',
    'Type 20 01 stores at once, but only in Editor Mode (22 01 00 1D 00 00 00 00 00 01). Without it the stored preset is damaged. The editor switches it on and off around each store.',
    'Type 22 <object> <place> <six nibbles for each value> changes values of the preset in use and the settings at once. Type 47 reads them. In Editor Mode the unit sends type 22 for changes at its panel. Request 45 02 00 00 gives the settings and the preset in use, type 20 02.',
    'Type 30 <place> <20 characters> stores the preset in use. Type 28 <place> 01 deletes a user preset. Never send type 28 for place 300 or higher: the unit clears the whole user bank. Never send type 60: it is a command line for the factory.',
    'Bank select (CC 0) 0, 1, 2 and a program change 1-100 load presets A0-1 to B9-5, 00-1 to 19-5 and 20-1 to 39-5. The controllers for the encoders (CC 16-18 from the factory) and the tap tempo (CC 19) can be chosen. The unit ignores notes and all other controllers.',
  ],
};
export default def;
