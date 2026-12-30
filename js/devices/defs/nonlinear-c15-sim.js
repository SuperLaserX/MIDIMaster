// A made-up C15 for the demo and the tests: it answers the web socket and the web addresses as the instrument does, as far as this editor uses them.
import * as S from './nonlinear-c15-sound.js';
import { initSettings, SETTING_KEYS, wordOf, ROUTES } from './nonlinear-c15-settings.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), G = (n) => S.at(`Global-${n}`);
/** Sounds of our own. */
export function demoSound(name, edit = {}, more = (d) => d) { const d = S.init(name); for (const [id, v] of Object.entries({ 'I-8': 0.8, 'I-27': 0.8, 'I-169': 0.5, ...edit })) S.set(d, S.at(id), v); return more(d) ?? d; }
const target = (d, id, macro, amount) => { S.setSource(d, S.at(id), macro); S.setAmount(d, S.at(id), amount); };
export const demoSounds = () => [
  demoSound('Plain Sine'), demoSound('Bright Pair', { 'I-60': 0.45, 'I-172': 0.4, 'I-83': 0.54, 'I-90': 0.3, 'I-241': 0.25 }, (d) => { target(d, 'I-60', 1, 0.4); target(d, 'I-241', 2, 0.5); S.set(d, S.at('Global-255'), 1); S.set(d, S.at('Global-277'), 0.5); return S.withWords(d, { macros: [['Bright', 'Self modulation of oscillator A'], ['Room', ''], ['', ''], ['', ''], ['', ''], ['', '']], more: [['Comment', 'A demo sound of this editor']] }); }),
  demoSound('Soft Comb', { 'I-175': 0.4, 'I-119': 0.6, 'I-0': 0.4, 'I-10': 0.7 }), S.withName(S.convert(demoSound('Two Rooms', { 'I-233': 0.4 }), 1), 'Two Rooms'), S.withName(S.convert(demoSound('Stack', { 'I-90': 0.2, 'I-172': 0.5 }), 2), 'Stack'),
];
export class C15Sim {
  constructor() {
    const set = initSettings(); this.settings = new Map([...SETTING_KEYS].map((k) => [k, wordOf(set, k)])); this.routes = ROUTES.flatMap(() => [1, 1, 1, 1, 1]); this.past = []; this.log = []; this.client = null; this.loaded = ''; this.modified = false;
    const list = demoSounds(); this.banks = [{ uuid: S.newUuid(), name: 'Demo bank', presets: list.slice(0, 3).map((d) => ({ uuid: S.newUuid(), d })) }, { uuid: S.newUuid(), name: 'Two parts', presets: list.slice(3).map((d) => ({ uuid: S.newUuid(), d })) }]; this.d = Uint8Array.from(list[1]); this.loaded = this.banks[0].presets[1].uuid;
  }
  // ---- what it says
  param(i) {
    const { d } = this, p = S.PARAMS[i], { n } = p, w = S.wordsOf(d), out = [`<value>${S.get(d, i)}</value>`]; if (p.mod) out.push(`<modSrc>${S.source(d, i)}</modSrc><modAmount>${S.amount(d, i)}</modAmount>`);
    if (p.part === 'Global') {
      const pedal = S.PEDALS.indexOf(n), rib = S.RIBBONS.indexOf(n), m = S.MACRO_IDS.indexOf(n), aspect = (t, k) => `<aspect type="${t}"><value>${S.field(d, k)}</value></aspect>`;
      if (pedal >= 0) out.push(`<pedal-mode>${S.field(d, 7 + pedal)}</pedal-mode>${aspect(0, pedal)}`); if (rib >= 0) out.push(`<ribbon-return-mode>${S.field(d, 11 + rib)}</ribbon-return-mode><ribbon-touch-behaviour>${S.field(d, 15 + rib)}</ribbon-touch-behaviour>`);
      if (n === S.BENDER) out.push(aspect(2, 4), aspect(3, 5)); if (n === S.TOUCH) out.push(aspect(1, 6)); if (m >= 0) out.push(`<givenName>${esc(w.macros?.[m]?.[0] ?? '')}</givenName><info>${esc(w.macros?.[m]?.[1] ?? '')}</info>`);
    }
    return `<parameter id="${p.id}" changed="1" locked="0">${out.join('')}</parameter>`;
  }
  place(uuid) { for (const b of this.banks) { const i = b.presets.findIndex((p) => p.uuid === uuid); if (i >= 0) return { b, i, p: b.presets[i] }; } return null; }
  say({ params = [], banks = false, settings = [], first = false } = {}) {
    const at = this.place(this.loaded), w = S.wordsOf(this.d);
    this.client?.onmessage?.({ data: `<nonlinear-world updateID="1"><undo><undo>${this.past.length}</undo><redo>0</redo></undo><device-information${first ? ' changed="1"' : ''}><software-version>26.34 (demo)</software-version></device-information>`
      + `<settings${settings.length ? ' changed="1"' : ''}>${settings.map(([k, v]) => `<${k}> <value changed="1">${esc(v)}</value></${k}>`).join('')}</settings><preset-manager>`
      + `<edit-buffer editbuffer-type="${S.TYPES[S.typeOf(this.d)]}" loaded-presets-name="${esc(at ? S.nameOf(at.p.d) : w.name)}" loaded-presets-bank-name="${esc(at?.b.name ?? '')}" loaded-preset="${this.loaded}" is-modified="${this.modified ? 1 : 0}" vg-I-name="${esc(w.I ?? '')}" vg-II-name="${esc(w.II ?? '')}" changed="1">${params.map((i) => this.param(i)).join('')}</edit-buffer>`
      + `<banks${banks ? ' changed="1"' : ''} selected-bank="${this.banks[0]?.uuid ?? ''}" selected-midi-bank="${this.midiBank ?? ''}">${banks ? this.banks.map((b, n) => `<preset-bank uuid="${b.uuid}" name="${esc(b.name)}" order-number="${n + 1}" changed="1">${b.comment ? `<attribute key="Comment">${esc(b.comment)}</attribute>` : ''}${b.presets.map((p) => `<preset uuid="${p.uuid}" name="${esc(S.nameOf(p.d))}" type="${S.TYPES[S.typeOf(p.d)]}"><attribute key="Comment">${esc(S.commentOf(p.d))}</attribute>${p.colour ? `<attribute key="color">${esc(p.colour)}</attribute>` : ''}</preset>`).join('')}</preset-bank>`).join('') : ''}</banks></preset-manager></nonlinear-world>` });
  }
  all(more) { this.say({ params: S.PARAMS.map((_, i) => i), ...more }); }
  // ---- what it hears
  socket() { const ws = { send: (t) => queueMicrotask(() => this.hear(t)), close: () => { if (this.client === ws) this.client = null; } }; setTimeout(() => { const old = this.client; this.client = ws; old?.onclose?.({}); this.all({ banks: true, first: true, settings: [...this.settings, this.routing()] }); }, 5); return ws; }
  routing() { return ['RoutingSettings', this.routes.join(',')]; }
  edit(ids, fn) { this.past.push(this.d); const old = this.d; this.d = fn(Uint8Array.from(old)) ?? this.d; this.modified = true; this.say({ params: ids ?? S.PARAMS.map((_, i) => i) }); }
  hear(t) {
    if (t.startsWith('/ping')) { this.client?.onmessage?.({ data: '/pong/0' }); return; } this.log.push(t); const [path, q] = t.split('?'), a = Object.fromEntries(new URLSearchParams(q)), i = S.at(a.id?.includes('-') ? a.id : `Global-${a.id}`), v = Number(a.value), op = path.split('/').pop(), k = S.PARAMS[i]?.n;
    const value = (d) => S.turn(d, i, v), field = (n, x) => this.edit([i], (d) => { S.setField(d, n, x); return d; });
    if (op === 'set-param') this.edit(S.MACRO_IDS.includes(k) ? null : [i], value); else if (op === 'set-mod-src') this.edit([i], (d) => S.setSource(d, i, Number(a.source))); else if (op === 'set-mod-amount') this.edit([i], (d) => S.setAmount(d, i, Number(a.amount)));
    else if (op === 'set-pedal-mode') field(7 + S.PEDALS.indexOf(k), ['stay', 'return-to-zero', 'return-to-center'].indexOf(a.mode)); else if (op === 'set-ribbon-return-mode') field(11 + S.RIBBONS.indexOf(k), Number(a.mode === 'return')); else if (op === 'set-ribbon-behaviour') field(15 + S.RIBBONS.indexOf(k), Number(a.mode === 'relative'));
    else if (op === 'set-aspect-control-position') field({ 0: S.PEDALS.indexOf(k), 1: 6, 2: 4, 3: 5 }[a.aspectType], v); else if (op === 'rename-mc' || op === 'set-macrocontrol-info') this.edit([i], (d) => { const m = (S.wordsOf(d).macros ?? []).map((x) => [...x]); m[S.MACRO_IDS.indexOf(k)][op === 'rename-mc' ? 0 : 1] = a['new-name'] ?? a.info; return S.withWords(d, { macros: m }); });
    else if (op === 'rename-part') this.edit([], (d) => S.withWords(d, { [a.part]: a.name })); else if (/^convert-to-/.test(op)) this.edit(null, (d) => S.convert(d, ['single', 'split', 'layer'].indexOf(op.slice(11)), a['voice-group']));
    else if (op === 'undo' && this.past.length) { this.d = this.past.pop(); this.all(); } else if (op === 'set-setting') { this.settings.set(a.key, a.value); this.say({ settings: [[a.key, a.value]] }); } else if (op === 'set-routing-aspect') { this.routes[5 * a['routing-entry'] + Number(a.aspect)] = Number(a.value); this.say({ settings: [this.routing()] }); }
    else if (op === 'load-preset') { const p = this.place(a.uuid); if (p) { this.past.push(this.d); this.d = Uint8Array.from(p.p.d); this.loaded = a.uuid; this.modified = false; this.all({ banks: true }); } } else this.memory(op, a);
  }
  memory(op, a) {
    const p = this.place(a.uuid ?? a.presetToOverwrite), bank = this.banks.find((b) => b.uuid === (a['bank-uuid'] ?? a.uuid)), kept = () => S.withWords(this.d, { uuid: undefined });
    if (op === 'overwrite-preset-with-editbuffer' && p) { p.p.d = S.withName(kept(), S.nameOf(p.p.d)); this.loaded = p.p.uuid; this.modified = false; } else if (op === 'append-preset' && bank) { bank.presets.push({ uuid: a.uuid, d: kept() }); this.loaded = a.uuid; this.modified = false; } else if (op === 'rename-preset' && p) p.p.d = S.withName(p.p.d, a.name);
    else if (op === 'rename-bank' && bank) bank.name = a.name; else if (op === 'select-midi-bank') this.midiBank = a.bank; else if (op === 'new-bank') this.banks.push({ uuid: S.newUuid(), name: a.name, presets: [] }); else if (op === 'set-preset-attribute' && p) { if (a.key === 'color') p.p.colour = a.value; else p.p.d = S.withComment(p.p.d, a.value); }
    else if (op === 'set-bank-attribute' && bank) bank.comment = a.value; else if (op === 'set-order-number' && bank) { this.banks.splice(this.banks.indexOf(bank), 1); this.banks.splice(Math.max(0, Number(a['order-number']) - 1), 0, bank); }
    else if (op === 'append-preset-to-bank' && this.place(a['preset-uuid']) && bank) bank.presets.push({ ...this.place(a['preset-uuid']).p, uuid: S.newUuid() });
    else if (op === 'move-preset-above' || op === 'move-preset-below') { const from = this.place(a.presetToMove); if (from.b !== this.place(a.anchor).b) { this.client?.onclose?.({}); return; } from.b.presets.splice(from.i, 1); from.b.presets.splice(this.place(a.anchor).i + Number(op.endsWith('below')), 0, from.p); } // (the program stops when the banks differ)
    this.say({ banks: true });
  }
  async fetch(url, { method = 'GET', body = '' } = {}) {
    const u = new URL(url), id = u.searchParams.get('uuid'), form = new URLSearchParams(body), ok = (t) => new Response(t), bank = (b) => S.writeBank({ ...b, presets: b.presets.map((p) => S.withWords(p.d, { uuid: p.uuid })) });
    if (method === 'POST' && u.pathname === '/presets/load-preset-from-xml') { this.past.push(this.d); this.d = S.readPreset(form.get('xml')); this.loaded = ''; this.modified = false; this.all(); return ok(''); }
    if (method === 'POST' && u.pathname === '/banks/import-bank') { const [b] = S.readFile(form.get('xml'))?.banks ?? []; if (b) { this.banks.push({ uuid: S.newUuid(), name: b.name, comment: b.comment, presets: b.presets.map((x) => ({ uuid: S.newUuid(), d: x.read() })) }); this.say({ banks: true }); } return ok(''); }
    if (u.pathname === '/banks/download-preset/') { const p = this.place(id); if (p) return ok(S.writePreset(p.p.d, id)); } if (u.pathname === '/banks/download-bank/') { const b = this.banks.find((x) => x.uuid === id); if (b) return ok(bank(b)); }
    if (u.pathname === '/presets/download-banks') return ok(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><preset-manager version="17">${this.banks.map((b) => bank(b).replace(/^<\?[^>]*>/, '')).join('')}</preset-manager>`); return new Response('', { status: 404 });
  }
  get options() { return { socket: () => this.socket(), fetch: (...a) => this.fetch(...a), secure: false }; }
}
