// The Nonlinear Labs C15 over its own Wi-Fi: the web socket and the few web addresses that its own graphical interface uses (port 8080 of the
// instrument). Proven with its program (26.34) in our emulator, tests/nonlinear-c15-emu.test.js. docs/devices/nonlinear-labs-c15.md.
//
//   linkOf(g)          the session of an editor; emits 'change' (state), 'sound' (the C15's sound changed), 'banks', 'settings'
//     .connect(host)   opens; throws with the reason        .close()
//     .push(d)         makes the sound of the C15 the same as d, by single changes or as a whole
//     .bank(uuid), .preset(uuid), .backup()   the texts of files
//
// The C15 believes what it is told: a parameter that it does not have stops its program, and it does not limit values. So every action is made here, from
// known numbers and inside their ranges; nothing that deletes, resets, updates or changes the network can be made.
import { Emitter } from '../../core/emitter.js';
import { gunzip } from '../../core/mainlib/packs/common.js';
import * as S from './nonlinear-c15-sound.js';
import { SETTING_KEYS } from './nonlinear-c15-settings.js';

export const HOST = '192.168.8.2', PORT = 8080, PING = 6000, WHOLE = 40, ECHO = 500;
const PEDAL = ['stay', 'return-to-zero', 'return-to-center'], TOUCH = ['absolute', 'relative'], BACK = ['stay', 'return'], num = (v) => String(Object.is(v, -0) ? 0 : v), UUID = /^[\w-]{8,64}$/;
const line = (path, args = {}) => `${path}?${Object.entries({ ...args, isOracle: 0 }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
const id = (u) => { if (!UUID.test(String(u))) throw new Error('Not a place on the C15.'); return u; }, part = (i) => (i ? 'II' : 'I');
export const COLOURS = ['none', 'green', 'blue', 'yellow', 'orange', 'purple', 'red'];
/** The actions this editor can make. */
export const act = {
  value: (i, v) => line('/param-editor/set-param', { id: S.PARAMS[i].id, value: num(Math.max(S.PARAMS[i].lo, Math.min(1, v)) || 0) }),
  source: (i, s) => { if (!S.PARAMS[i].mod) throw new Error('No modulation here.'); return line('/param-editor/set-mod-src', { source: s, id: S.PARAMS[i].id }); },
  amount: (i, v) => { if (!S.PARAMS[i].mod) throw new Error('No modulation here.'); return line('/param-editor/set-mod-amount', { amount: num(v), id: S.PARAMS[i].id }); },
  field: (k, v) => (k < 7 ? line('/param-editor/set-aspect-control-position', k < 4 ? { id: `Global-${S.PEDALS[k]}`, aspectType: 0, value: num(v) } : { id: `Global-${k === 6 ? S.TOUCH : S.BENDER}`, aspectType: { 4: 2, 5: 3, 6: 1 }[k], value: num(v) })
    : k < 11 ? line('/param-editor/set-pedal-mode', { id: S.PEDALS[k - 7], mode: PEDAL[v] }) : k < 15 ? line('/param-editor/set-ribbon-return-mode', { id: S.RIBBONS[k - 11], mode: BACK[v] }) : line('/param-editor/set-ribbon-behaviour', { id: S.RIBBONS[k - 15], mode: TOUCH[v] })),
  macro: (k, name) => line('/param-editor/rename-mc', { id: `Global-${S.MACRO_IDS[k]}`, 'new-name': name }), macroInfo: (k, t) => line('/param-editor/set-macrocontrol-info', { id: `Global-${S.MACRO_IDS[k]}`, info: t }),
  partName: (i, name) => line('/param-editor/rename-part', { part: part(i), name }), convert: (type, i = 0) => line(`/param-editor/convert-to-${['single', 'split', 'layer'][type]}`, { 'voice-group': part(i) }),
  route: (row, a, on) => { if (!(row >= 0 && row < 13 && a >= 0 && a < 5)) throw new Error('No such place.'); return line('/settings/set-routing-aspect', { 'routing-entry': row, aspect: a, value: on ? 1 : 0 }); }, undo: () => line('/undo/undo'), redo: () => line('/undo/redo'), setting: (key, v) => { if (!SETTING_KEYS.has(key)) throw new Error('Not a setting of this editor.'); return line('/settings/set-setting', { key, value: v }); },
  load: (u) => line('/banks/load-preset', { uuid: id(u) }), select: (u) => line('/banks/select-preset', { uuid: id(u) }), selectBank: (u) => line('/presets/select-bank', { uuid: id(u) }), midiBank: (u) => line('/presets/select-midi-bank', { bank: u ? id(u) : '' }), overwrite: (u) => line('/banks/overwrite-preset-with-editbuffer', { presetToOverwrite: id(u) }),
  append: (bank, u) => line('/banks/append-preset', { 'bank-uuid': id(bank), uuid: id(u) }), rename: (u, name) => line('/banks/rename-preset', { uuid: id(u), name }), renameBank: (u, name) => line('/presets/rename-bank', { uuid: id(u), name }),
  comment: (u, t) => line('/banks/set-preset-attribute', { uuid: id(u), key: 'Comment', value: t }), newBank: (name) => line('/presets/new-bank', { x: 0, y: 0, name }), tag: (u, t) => { if (!COLOURS.includes(t)) throw new Error('No such colour.'); return line('/banks/set-preset-attribute', { uuid: id(u), key: 'color', value: t }); },
  bankComment: (u, t) => line('/banks/set-bank-attribute', { uuid: id(u), key: 'Comment', value: t }), bankNumber: (u, n) => { if (!(Number.isInteger(n) && n > 0)) throw new Error('No such number.'); return line('/banks/set-order-number', { uuid: id(u), 'order-number': n }); },
  // Inside one bank only: moving a preset into another bank with these stops the program of the C15 (26.34; the preset still asks its old bank for its
  // place). Unit.move holds this rule. A copy into another bank is safe.
  above: (u, next) => line('/banks/move-preset-above', { presetToMove: id(u), anchor: id(next) }), below: (u, next) => line('/banks/move-preset-below', { presetToMove: id(u), anchor: id(next) }), copyTo: (bank, u) => line('/banks/append-preset-to-bank', { 'bank-uuid': id(bank), 'preset-uuid': id(u) }),
};

// ------------------------------------------------------------------ what the C15 says
const PARAM = /<parameter id="([^"]+)" changed="1"[^>]*>([^]*?)<\/parameter>/g, tag = (x, t) => { const m = new RegExp(`<${t}>([^<]*)</${t}>`).exec(x); return m ? S.plain(m[1]) : null; };
const attrs = (x) => Object.fromEntries([...x.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], S.plain(m[2])])), ASPECT = { 0: (n) => S.PEDALS.indexOf(n), 1: () => 6, 2: () => 4, 3: () => 5 };
const attribute = (x, key) => S.plain(new RegExp(`<attribute key="${key}">([^<]*)<`).exec(x ?? '')?.[1] ?? '');
/** A message -> what is new in it: { params: [[index, { value, source, amount, fields, name, info }]], sound, banks, settings, info }. */
export function readNews(x) {
  const cut = (t) => { const a = x.indexOf(`<${t}`), b = x.indexOf(`</${t}>`, a); return a < 0 ? '' : x.slice(a, b < 0 ? undefined : b); }, eb = cut('edit-buffer'), params = [];
  for (const [, pid, body] of eb.matchAll(PARAM)) {
    const i = S.at(pid); if (i === undefined) continue; const n = S.PARAMS[i].n, flat = body.replace(/<aspect [^]*?<\/aspect>/g, ''), q = { fields: [] }, take = (k, t) => { const v = tag(flat, t); if (v !== null) q[k] = Number(v); };
    take('value', 'value'); take('source', 'modSrc'); take('amount', 'modAmount'); if (S.PARAMS[i].part === 'Global') {
      const place = (list, t, base) => { const k = list.indexOf(n), v = tag(flat, t); if (k >= 0 && v !== null) q.fields.push([base + k, Number(v)]); }; place(S.PEDALS, 'pedal-mode', 7); place(S.RIBBONS, 'ribbon-return-mode', 11); place(S.RIBBONS, 'ribbon-touch-behaviour', 15);
      for (const a of body.matchAll(/<aspect ([^>]*)>([^]*?)<\/aspect>/g)) { const k = ASPECT[attrs(a[1]).type]?.(n) ?? -1, v = tag(a[2], 'value'); if (k >= 0 && v !== null) q.fields.push([k, Number(v)]); }
      const m = S.MACRO_IDS.indexOf(n); if (m >= 0) Object.assign(q, { macro: m, name: tag(flat, 'givenName') ?? '', info: tag(flat, 'info') ?? '' });
    }
    params.push([i, q]);
  }
  const e = attrs(/<edit-buffer ([^>]*)>/.exec(x)?.[1] ?? ''), sound = e['editbuffer-type'] ? { type: Math.max(0, S.TYPES.indexOf(e['editbuffer-type'])), name: e['loaded-presets-name'] ?? '', bank: e['loaded-presets-bank-name'] ?? '', preset: e['loaded-preset'] ?? '', modified: e['is-modified'] === '1', I: e['vg-I-name'] ?? '', II: e['vg-II-name'] ?? '', changed: e.changed === '1' } : null;
  let banks = null; const b = cut('banks'), bh = attrs(/^<banks ([^>]*)>/.exec(b)?.[1] ?? '');
  if (bh.changed === '1') banks = { selected: bh['selected-bank'] ?? '', midi: bh['selected-midi-bank'] ?? '', list: [...b.matchAll(/<preset-bank ([^>]*)>([^]*?)<\/preset-bank>/g)].map(([, h, body]) => { const a = attrs(h); const own = body.replace(/<preset uuid=[^>]*[^/]>[^]*?<\/preset>/g, ''); return { uuid: a.uuid, name: a.name, order: Number(a['order-number']), selected: a['selected-preset'] ?? '', ...(a.changed === '1' ? { comment: attribute(own, 'Comment'), state: tag(own, 'state') ?? '', changedAt: tag(own, 'date-of-last-change') ?? '' } : {}), presets: a.changed === '1' ? [...body.matchAll(/<preset (uuid=[^>]*)>([^]*?)<\/preset>|<preset (uuid=[^>]*)\/>/g)].map((m) => { const p = attrs(m[1] ?? m[3]); return { uuid: p.uuid, name: p.name, type: p.type, comment: attribute(m[2], 'Comment'), colour: attribute(m[2], 'color') || 'none' }; }) : null }; }) };
  const settings = [...cut('settings').matchAll(/<(\w+)>\s*<value changed="1">([^<]*)<\/value>/g)].map((m) => [m[1], S.plain(m[2])]), d = cut('device-information'), info = /changed="1"/.test(d.slice(0, 60)) ? { version: tag(d, 'software-version'), ssid: tag(d, 'ssid') } : null, u = cut('undo');
  return { params, sound, banks, settings, info, undo: Number(tag(u, 'undo') ?? 0), redo: Number(tag(u, 'redo') ?? 0) };
}
/** One piece of news into a sound. */
export function apply(d, i, q) { if (q.value !== undefined) S.set(d, i, q.value); if (q.source !== undefined) S.setSource(d, i, q.source); if (q.amount !== undefined) S.setAmount(d, i, q.amount); for (const [k, v] of q.fields ?? []) S.setField(d, k, v); return d; }
const near = (a, b) => Math.abs(a - b) < 1e-9;
/** The actions that turn sound a into sound b, or null when it takes the whole sound. */
export function plan(a, b) {
  a = Uint8Array.from(a); // a macro control moves its targets on the C15 too: only it goes out
  if (S.typeOf(a) !== S.typeOf(b)) return null; const out = [], touched = new Set(), hit = (i) => touched.add(i), x = S.wordsOf(a), y = S.wordsOf(b);
  for (let k = 7; k < 19; k++) if (S.field(a, k) !== S.field(b, k)) { out.push(act.field(k, S.field(b, k))); hit(S.at(`Global-${k < 11 ? S.PEDALS[k - 7] : S.RIBBONS[(k - 11) % 4]}`)); } // first: they may move the value
  const done = new Set(); S.PARAMS.forEach((p, i) => { if (p.group[1] === 'CS' && (touched.has(i) || !near(S.get(a, i), S.get(b, i)))) { out.push(act.value(i, S.get(b, i))); hit(i); done.add(i); } }); // the sources move the macro controls
  for (const [k, n] of S.MACRO_IDS.entries()) { const i = S.at(`Global-${n}`), v = S.get(b, i); if (!near(S.get(a, i), v)) { out.push(act.value(i, v)); hit(i); done.add(i); S.moveMacro(a, k, v); } }
  S.PARAMS.forEach((p, i) => {
    if (done.has(i)) return; if (p.mod) { const s = S.source(b, i); if (S.source(a, i) !== s) { out.push(act.source(i, s)); hit(i); } if (!near(S.amount(a, i), S.amount(b, i)) || (s && S.source(a, i) !== s && S.amount(b, i))) { out.push(act.amount(i, S.amount(b, i))); hit(i); } }
    if (!near(S.get(a, i), S.get(b, i))) { out.push(act.value(i, S.get(b, i))); hit(i); S.turn(a, i, S.get(b, i)); }
  });
  for (let k = 0; k < 7; k++) if (!near(S.field(a, k), S.field(b, k))) { out.push(act.field(k, S.field(b, k))); hit(S.at(`Global-${k < 4 ? S.PEDALS[k] : k === 6 ? S.TOUCH : S.BENDER}`)); }
  S.MACROS.forEach((_, k) => { const p = x.macros?.[k] ?? ['', ''], q = y.macros?.[k] ?? ['', '']; if (p[0] !== q[0]) out.push(act.macro(k, q[0])); if (p[1] !== q[1]) out.push(act.macroInfo(k, q[1])); });
  if ((x.I ?? '') !== (y.I ?? '')) out.push(act.partName(0, y.I ?? '')); if ((x.II ?? '') !== (y.II ?? '')) out.push(act.partName(1, y.II ?? '')); return out.length > WHOLE ? null : { out, touched };
}

// ------------------------------------------------------------------ the session
export const STATE_TEXT = { unsupported: 'A browser does not let a secure (https) page talk to the C15. Use the MIDIMaster desktop app, or start MIDIMaster on this computer (http://localhost).', idle: 'Not connected.', opening: 'Connecting...', open: 'Connected.', lost: 'The connection was lost.', failed: 'Not connected.' };
const TAKEN = 'The C15 talks to one page at a time. Close its own page in the browser, then connect again.';
/** The address that was typed, or '' when it is not a plain address of a private network: the editor talks to nothing else. */
export const cleanHost = (t) => { const s = String(t ?? '').trim().replace(/^(https?|wss?):\/\//i, '').replace(/[/:].*$/, ''), n = /^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(s) ? s.split('.').map(Number) : null; return n && n.every((x) => x < 256) && (n[0] === 10 || (n[0] === 172 && n[1] >= 16 && n[1] < 32) || (n[0] === 192 && n[1] === 168)) ? s : ''; };
export class C15Link extends Emitter {
  constructor(g, { socket = (u) => new WebSocket(u), fetch: get = (...a) => fetch(...a), secure = globalThis.location?.protocol === 'https:' } = {}) {
    super(); Object.assign(this, { g, socket, get, state: secure ? 'unsupported' : 'idle', why: '', host: '', sound: null, now: null, info: {}, banks: [], bankNow: '', midiBank: '', settings: new Map(), hot: new Map(), late: new Map(), undo: 0, redo: 0 }); g?.on?.('destroyed', () => this.close());
  }
  get open() { return this.state === 'open'; }
  say(state, why = '') { this.state = state; this.why = why; this.emit('change', state); }
  connect(host = HOST) {
    if (this.state === 'unsupported') return Promise.reject(new Error(STATE_TEXT.unsupported)); if (this.open) return Promise.resolve(this); if (this.opening) return this.opening; const to = cleanHost(host); if (!to) return Promise.reject(new Error('The address of a C15 is a number in a private network, such as 192.168.8.2.')); this.host = to;
    this.opening = new Promise((ok, no) => {
      this.say('opening'); let ws; const fail = (why) => { clearTimeout(timer); this.stop(ws); this.say('failed', why); no(new Error(why)); }, timer = setTimeout(() => fail('No answer from the C15.'), 15000);
      try { ws = this.socket(`ws://${to}:${PORT}/ws/`); } catch (err) { fail(err.message); return; } this.ws = ws; this.sound = null; this.banks = [];
      ws.onmessage = (e) => { const t = String(e.data); this.heardAt = Date.now(); if (t.startsWith('/pong')) return; this.hear(t); if (this.state === 'opening' && this.sound) { clearTimeout(timer); this.beat = setInterval(() => this.ping(), PING); this.beat?.unref?.(); this.say('open'); ok(this); } };
      ws.onerror = () => { if (this.state === 'opening') fail(`No C15 at ${to}. Is this computer in its Wi-Fi network?`); }; ws.onclose = () => { if (this.ws !== ws) return; if (this.state === 'opening') fail(`No C15 at ${to}. Is this computer in its Wi-Fi network?`); else if (this.open) { this.stop(ws); this.say('lost', TAKEN); } };
    }).finally(() => { this.opening = null; });
    return this.opening;
  }
  ping() { if (Date.now() - this.heardAt > 4 * PING) { this.stop(this.ws); this.say('lost', 'The C15 does not answer.'); return; } this.ws?.send('/ping/0'); }
  stop(ws) { clearInterval(this.beat); clearTimeout(this.timer); this.hot.clear(); this.late.clear(); if (this.ws === ws) this.ws = null; try { ws?.close(); } catch { /* closed */ } }
  close() { const was = this.state; this.stop(this.ws); if (was !== 'unsupported') this.say('idle'); }
  send(list) { if (!this.open) throw new Error('The C15 is not connected.'); for (const t of [list].flat()) this.ws.send(t); }

  hear(t) {
    const n = readNews(t); if (!n.sound && !n.params.length && !n.banks && !n.settings.length) return; const now = Date.now(); let d = this.sound ?? S.init(''), changed = false;
    if (n.info) this.info = { ...this.info, ...n.info }; this.undo = n.undo; this.redo = n.redo;
    for (const [i, q] of n.params) { if (this.hot.get(i) > now) { this.late.set(i, { ...this.late.get(i), ...q }); this.wait(); continue; } apply(d, i, q); changed = true; }
    if (n.sound) {
      const w = S.wordsOf(d), macros = w.macros ?? S.MACROS.map(() => ['', '']), was = JSON.stringify([w.macros, w.I, w.II, w.name, S.typeOf(d)]); for (const [, q] of n.params) if (q.macro !== undefined) macros[q.macro] = [q.name, q.info];
      S.setType(d, n.sound.type); const words = { macros, I: n.sound.I, II: n.sound.II, name: n.sound.name || w.name || 'Init' }; if (JSON.stringify([macros, words.I, words.II, words.name, n.sound.type]) !== was) { d = S.withWords(d, words); changed = true; }
      const old = this.now; this.now = n.sound; if (old?.modified !== n.sound.modified || old?.preset !== n.sound.preset) this.emit('banks');
    }
    this.sound = d; if (changed && this.open) this.emit('sound', d);
    if (n.banks) { const had = new Map(this.banks.map((b) => [b.uuid, b])); this.banks = n.banks.list.map((b) => { const old = had.get(b.uuid); return { comment: '', state: '', changedAt: '', ...old, ...b, presets: b.presets ?? old?.presets ?? [] }; }).sort((a, b) => a.order - b.order); this.bankNow = n.banks.selected; this.midiBank = n.banks.midi; this.emit('banks'); }
    if (n.settings.length) { for (const [k, v] of n.settings) this.settings.set(k, v); this.emit('settings'); }
  }
  /** An answer to our own change comes late, while a knob still moves: it waits until the knob rests. */
  wait() { clearTimeout(this.timer); this.timer = setTimeout(() => { const now = Date.now(); let left = false, any = false; for (const [i, q] of this.late) { if (this.hot.get(i) > now) { left = true; continue; } this.late.delete(i); this.hot.delete(i); if (this.sound) { apply(this.sound, i, q); any = true; } } if (any) this.emit('sound', this.sound); if (left) this.wait(); }, ECHO + 50); this.timer?.unref?.(); }
  /** The sound of the page to the C15. Changes that come while one goes out follow together. */
  push(d) { this.want = d; return (this.pushing ??= this.run()); }
  async run() {
    try {
      while (this.want && this.open && this.sound) {
        const to = this.want; this.want = null; const p = plan(this.sound, to);
        if (p) { const until = Date.now() + ECHO; for (const i of p.touched) this.hot.set(i, until); if (p.out.length) this.send(p.out); const name = S.nameOf(this.sound); this.sound = S.withName(Uint8Array.from(to), name); } else await this.load(to);
        await new Promise((ok) => { setTimeout(ok, 40); });
      }
    } finally { this.pushing = null; }
    return true;
  }
  /** A web address of the connected C15, never another one. */
  web(path, how = {}) { if (!this.open) throw new Error('The C15 is not connected.'); return this.get(`http://${this.host}:${PORT}${path}`, { ...how, redirect: 'error', credentials: 'omit' }); }
  async post(path, body) { const r = await this.web(path, { method: 'POST', body }); if (!r.ok) throw new Error(`The C15 refused this (${r.status}).`); return r; }
  async read(path) { const r = await this.web(path); if (!r.ok) throw new Error('The C15 does not give this file.'); return r; }
  /** A whole sound into the C15, as its own "load from file" does. The memory stays as it is. */
  async load(d) { this.hot.clear(); this.late.clear(); await this.post('/presets/load-preset-from-xml', `xml=${encodeURIComponent(S.writePreset(d, S.newUuid()))}&isOracle=0`); this.sound = Uint8Array.from(d); }
  async bank(uuid) { return (await this.read(`/banks/download-bank/?uuid=${id(uuid)}`)).text(); }
  async preset(uuid) { return (await this.read(`/banks/download-preset/?uuid=${id(uuid)}`)).text(); }
  /** Every bank, as the C15's own backup file: { bytes (packed), text }. */
  async backup() { const bytes = new Uint8Array(await (await this.read('/presets/download-banks')).arrayBuffer()); return { bytes, text: await unpackText(bytes) }; }
  /** A bank as a new bank. Nothing on the C15 is replaced. */
  async sendBank(xml, fileName) { await this.post('/banks/import-bank', `xml=${encodeURIComponent(xml)}&x=0&y=0&fileName=${encodeURIComponent(fileName)}&isOracle=0`); }
  /** Waits until a check of the state is true. */
  until(ok, ms = 8000) { const end = Date.now() + ms; return new Promise((yes, no) => { const look = () => { const r = ok(); if (r) yes(r); else if (!this.open) no(new Error('The connection to the C15 was lost.')); else if (Date.now() > end) no(new Error('The C15 did not do this.')); else setTimeout(look, 40); }; look(); }); }
}
/** The text of a file: banks are plain, backups are packed. */
export async function unpackText(bytes) { const b = bytes[0] === 0x1f && bytes[1] === 0x8b ? await gunzip(bytes) : bytes; return new TextDecoder().decode(b); }
const links = new WeakMap();
export function linkOf(g, options) { let l = links.get(g); if (!l) { l = new C15Link(g, options ?? g.c15ForTest ?? {}); links.set(g, l); } return l; }
