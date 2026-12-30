// The Nonlinear Labs C15 on the pages: while it is connected, the Sound page is the sound that it plays, both ways. docs/devices/nonlinear-labs-c15.md.
import { Emitter } from '../../core/emitter.js';
import { linkOf, act } from './nonlinear-c15-link.js';
import * as S from './nonlinear-c15-sound.js';
import { settingsFrom, SETTING_KEYS, wordOf } from './nonlinear-c15-settings.js';

const units = new WeakMap();
export const unitFor = (ctx) => units.get(ctx?.data) ?? null;
export class Unit extends Emitter {
  static of(g) { let u = units.get(g.objectData); if (!u) { u = new Unit(g); units.set(g.objectData, u); } return u; }
  constructor(g) {
    super(); Object.assign(this, { g, L: linkOf(g), follow: false, own: false, named: null, edited: false }); const { L } = this;
    this.offs = [L.on('sound', () => { if (this.follow) this.take(); }), L.on('settings', () => { if (L.open) this.set('settings', settingsFrom(L.settings)); }), L.on('change', () => { if (!L.open) this.follow = false; this.emit('state'); }), L.on('banks', () => this.emit('banks')),
      g.on?.('object', (key) => { if (this.own) return; if (key === 'sound') { this.edited = true; this.fromPage(); } else if (key === 'settings') this.saveSettings(g.objectData.settings); this.emit('state'); })]; g.offs?.push(...this.offs);
  }
  get live() { return this.L.open; }
  report(err, what) { this.g.error(err, what); }
  set(key, d, how = { fromUnit: true }) { this.own = true; try { this.g.setObjectData(key, d, how); } finally { this.own = false; } }
  /** Connect. A sound that was changed on the page before stays there until Send or Read. */
  async connect(host) {
    await this.L.connect(host); this.set('settings', settingsFrom(this.L.settings)); const keep = this.edited && !!this.g.objectData.sound;
    if (!keep) this.readSound(); this.emit('state'); return keep;
  }
  readSound() { if (!this.L.sound) throw new Error('The C15 is not connected.'); this.follow = true; this.named = null; this.take(); this.edited = false; return this.g.objectData.sound; }
  /** The sound of the C15 on the page. A name typed here stays until another preset is loaded. */
  take() {
    const d = Uint8Array.from(this.L.sound), now = this.g.objectData.sound, name = S.nameOf(d), mine = now && this.named === name ? S.wordsOf(now) : null; this.named = name;
    const next = mine ? S.withWords(d, { name: mine.name, more: mine.more ?? [], uuid: mine.uuid }) : d; if (now && now.length === next.length && next.every((b, i) => b === now[i])) return; this.set('sound', next);
  }
  fromPage(d = this.g.objectData.sound) { if (!this.live) { this.edited = true; return; } if (this.follow && d) this.L.push(Uint8Array.from(d)).catch((e) => this.report(e, 'Sending')); }
  async send(d) { if (!this.live) throw new Error('Connect the C15 first (C15 page).'); await this.L.load(Uint8Array.from(d)); this.follow = true; this.edited = false; this.named = S.nameOf(d); this.emit('state'); }
  /** A change made on one of the own pages. */
  change(fn) { const d = Uint8Array.from(this.g.objectData.sound ?? S.init()), r = fn(d) ?? d; this.set('sound', r, { edit: true, key: 'macros', sent: this.live && this.follow }); this.fromPage(r); this.emit('state'); }
  saveSettings(d) { if (!this.live || !d) return; const out = []; for (const k of SETTING_KEYS) { const w = wordOf(d, k), was = this.L.settings.get(k); if (was === undefined || was === w || (Number.isFinite(Number(w)) && w !== '' && Math.abs(Number(w) - Number(was)) < 1e-6)) continue; out.push(act.setting(k, w)); this.L.settings.set(k, w); } if (out.length) this.L.send(out); }
  /** Single, Split or Layer. The C15 does this itself. keep: the part that stays in a Single sound. */
  async convert(type, keep = 'I') {
    const d = this.g.objectData.sound ?? S.init(); if (type === S.typeOf(d)) return;
    if (!this.live || !this.follow) { this.change((o) => S.convert(o, type, keep)); return; }
    await this.L.pushing; this.L.send(act.convert(type, keep === 'II' ? 1 : 0)); await this.L.until(() => S.typeOf(this.L.sound) === type); this.named = null; this.take();
  }
  // ---- the memory
  findPreset(uuid) { for (const b of this.L.banks) { const p = b.presets.find((x) => x.uuid === uuid); if (p) return { b, p }; } return null; }
  async open(uuid) { const f = S.readFile(await this.L.preset(uuid)); if (!f?.banks[0]?.presets[0]) throw new Error('The C15 sent no preset.'); return f.banks[0].presets[0].read(); }
  async load(uuid) { this.follow = true; this.named = null; this.L.send([act.select(uuid), act.load(uuid)]); await this.L.until(() => this.L.now?.preset === uuid); this.readSound(); }
  async settle() { await this.L.pushing; if (!this.follow) await this.send(this.g.objectData.sound); }
  /** The sound of the page into a place of the memory. The old preset goes into the Branch Library first. */
  async overwrite(uuid) {
    const was = this.findPreset(uuid); if (!was) throw new Error('This preset is no longer on the C15.'); const old = await this.L.preset(uuid);
    await this.g.host?.library?.put({ device: this.g.entry.id, name: `${was.p.name} (before)`, bytes: new TextEncoder().encode(old), kind: 'c15', notes: `Replaced on the C15, bank ${was.b.name}` });
    await this.settle(); const name = S.nameOf(this.g.objectData.sound); this.L.send(act.overwrite(uuid)); await this.L.until(() => this.L.now?.preset === uuid && !this.L.now.modified); await this.title(uuid, name);
  }
  /** One place up (-1) or down (1) in its own bank. */
  async move(uuid, by) {
    const at = this.findPreset(uuid), list = at?.b.presets ?? [], i = list.findIndex((p) => p.uuid === uuid), next = list[i + by]; if (!at || !next) return; const { name } = at.p;
    this.L.send(by < 0 ? act.above(uuid, next.uuid) : act.below(uuid, next.uuid)); await this.L.until(() => { const f = this.findPreset(uuid); return f && f.b.presets.indexOf(f.p) === i + by; }).catch(() => { throw new Error(`The C15 did not move ${name}.`); });
  }
  /** A copy at the end of another bank. The preset stays where it is. */
  async copy(uuid, bank) { const to = () => this.L.banks.find((b) => b.uuid === bank), n = to()?.presets.length; if (n === undefined || !this.findPreset(uuid)) throw new Error('This place is no longer on the C15.'); this.L.send(act.copyTo(bank, uuid)); await this.L.until(() => to()?.presets.length === n + 1); return to().presets.at(-1).uuid; }
  /** The name, the comment and the colour of a preset; the name, the comment and the number of a bank. Only what changed goes out. */
  async edit(uuid, { name, comment, colour }) { const now = () => this.findPreset(uuid)?.p, p = now(); if (!p) throw new Error('This preset is no longer on the C15.'); const out = []; if (name && name !== p.name) out.push(act.rename(uuid, name)); if (comment !== p.comment) out.push(act.comment(uuid, comment)); if (colour !== p.colour) out.push(act.tag(uuid, colour)); if (!out.length) return; if (this.L.now?.preset === uuid && name) this.L.now.name = name; this.L.send(out); await this.L.until(() => { const q = now(); return q && (!name || q.name === name) && q.comment === comment && q.colour === colour; }); }
  async editBank(uuid, { name, comment, order }) { const now = () => this.L.banks.find((b) => b.uuid === uuid), b = now(); if (!b) throw new Error('This bank is no longer on the C15.'); const to = Math.max(1, Math.min(this.L.banks.length, Math.round(order) || b.order)), out = []; if (name && name !== b.name) out.push(act.renameBank(uuid, name)); if (comment !== b.comment) out.push(act.bankComment(uuid, comment)); if (to !== b.order) out.push(act.bankNumber(uuid, to)); if (!out.length) return; this.L.send(out); await this.L.until(() => { const q = now(); return q && (!name || q.name === name) && q.comment === comment && q.order === to; }); }
  async append(bank) { await this.settle(); const uuid = S.newUuid(), name = S.nameOf(this.g.objectData.sound); this.L.send(act.append(bank, uuid)); await this.L.until(() => this.findPreset(uuid)); await this.title(uuid, name); return uuid; }
  async title(uuid, name) { if (name && this.findPreset(uuid)?.p.name !== name) { this.L.send(act.rename(uuid, name)); await this.L.until(() => this.findPreset(uuid)?.p.name === name); } const text = S.commentOf(this.g.objectData.sound); if (this.findPreset(uuid) && this.findPreset(uuid).p.comment !== text) { this.L.send(act.comment(uuid, text)); await this.L.until(() => this.findPreset(uuid)?.p.comment === text); } }
}
