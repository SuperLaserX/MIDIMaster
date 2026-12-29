// A Nord Modular G2 as the app opens it (the real GenericContext), on a pretend USB port and pretend MIDI ports.
import { Emitter } from '../../js/core/emitter.js';
import { GenericContext } from '../../js/devices/generic/module.js';
import { Unit } from '../../js/devices/defs/clavia-g2-unit.js';
import { FakeG2, fakeUsb } from '../../js/devices/defs/clavia-g2-sim.js';
import * as F from '../../js/devices/defs/clavia-g2-format.js';
import * as X from '../../js/devices/defs/clavia-g2-protocol.js';
import { MODULES } from '../../js/devices/defs/clavia-g2-modules.js';
import { assign } from '../../js/devices/defs/clavia-g2-page.js';

export const rest = (ms = 30) => new Promise((r) => { setTimeout(r, ms); });
export async function openUnit(def, { unit = new FakeG2(), usb = true, midi = false } = {}) {
  const errors = [], saved = [], sent = [];
  const transport = Object.assign(new Emitter(), { input: midi ? { name: 'MIDI' } : null, output: midi ? { name: 'MIDI' } : null, send(b) { sent.push([...b]); for (const r of (b[0] === 0xf0 && unit.midi(b)) || []) setTimeout(() => this.emit('sysex', Uint8Array.from(r)), 0); } });
  const host = { demo: false, transport, useTransport() {}, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async (e) => { saved.push(e); return saved.length; }, list: async () => saved }, setBusy() {}, error: (e, w) => errors.push(`${w}: ${e.message}`), setStatus() {}, setOnline() {}, shell: { real: {} } };
  const g = new GenericContext(host, { id: 'clavia-nord-modular-g2', model: 'Nord Modular G2', sysex: '33' }, def); g.client.s.minGap = 0; g.usbForTest = fakeUsb({ allowed: usb, unit }); const u = Unit.of(g); def._test.state.unit = u;
  if (usb) await u.L.connect(); const settled = async () => { for (let i = 0; i < 400; i++) { await rest(2); await u.L.line; if (!u.slots.some((s) => s.running) && !u.perfRun && i > 3 && u.slot.known) { await rest(1); if (!u.slots.some((s) => s.running) && !u.perfRun) return; } } throw new Error('The unit does not come to rest.'); };
  if (usb) { await settled(); await rest(20); await settled(); } return { g, u, unit, errors, saved, sent, transport, settled, usb: g.usbForTest };
}
/** A patch by what it says, without the order of its parts. */
export function plain(p) {
  F.settle(p); const k = (t) => t && [t.area, t.module, t.param].join(), sorted = (l) => [...l].sort();
  return {
    name: p.name, text: p.text, head: [p.head.voices, p.head.bar, p.head.mono, p.head.cables, p.head.variation, p.head.category], settings: p.settings.map((g) => g.slice(0, 8)), knobs: p.knobs.map(k), controls: sorted(p.controls.map((c) => `${c.cc}:${k(c)}`)), morphs: p.morphs.slice(0, 8).map((l) => sorted((l || []).filter((m) => m.range).map((m) => `${k(m)}:${m.morph}:${m.range}`))), labels: p.labels,
    areas: p.areas.map((A) => ({ modules: [...A.modules].sort((a, b) => a.index - b.index).map((m) => [m.type, m.index, m.x, m.y, m.color, m.uprate, m.name, m.vars.slice(0, 8), m.values, m.labels]), cables: sorted(A.cables.map((c) => [c.color, c.from, c.fromPin, c.fromOut, c.to, c.toPin].join())) })),
  };
}
/** What the unit holds, asked apart from the editor. `say(message) -> answers` */
export function held(say, slot) {
  const one = (m) => say(m).find(X.isAnswer), p = F.patchOf(F.split(one(X.ask.patch(slot)), 3), X.nameAt(one(X.ask.patchName(slot)), 4)[0]); p.text = String.fromCharCode(...one(X.ask.text(slot)).slice(6)); return p;
}
/** Edits as the pages make them, chosen by a fixed series of numbers. */
export function editor(u, seed) {
  let s = seed; const R = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; }, types = Object.keys(MODULES).map(Number).filter((t) => t !== 126), any = (p) => { for (let i = 0; i < 20; i++) { const area = R(2), m = p.areas[area].modules[R(p.areas[area].modules.length || 1)]; if (m && MODULES[m.type].params.length) return { area, module: m.index, param: R(MODULES[m.type].params.length), m }; } return null; };
  const cable = (p) => { const A = p.areas[R(2)], f = A.modules.filter((m) => MODULES[m.type].outs.length), t = A.modules.filter((m) => MODULES[m.type].ins.length); if (!f.length || !t.length) return; const a = f[R(f.length)], b = t[R(t.length)], c = { color: 1, from: a.index, fromPin: R(MODULES[a.type].outs.length), fromOut: 1, to: b.index, toPin: R(MODULES[b.type].ins.length) }; if (!A.cables.some((o) => o.to === c.to && o.toPin === c.toPin)) A.cables.push(c); };
  const moves = {
    add: () => u.change(null, (p) => { const area = R(2), A = p.areas[area], y = Math.max(0, ...A.modules.map((m) => m.y + MODULES[m.type].height)); if (A.modules.length > 14 || y > 100) return; let i = 1; while (A.modules.some((m) => m.index === i)) i++; A.modules.push(F.newModule(types[R(types.length)], i, 0, y, `N${i}`)); }),
    cable: () => u.change(null, cable), cut: () => u.change(null, (p) => { const A = p.areas[R(2)]; if (A.cables.length) A.cables.splice(R(A.cables.length), 1); }), remove: () => u.change(null, (p) => { const A = p.areas[R(2)]; if (A.modules.length < 3) return; const [m] = A.modules.splice(R(A.modules.length), 1); A.cables = A.cables.filter((c) => c.from !== m.index && c.to !== m.index); }),
    turn: () => { const t = any(u.patch); if (t) for (let i = 0; i < 3; i++) u.value('t', t.area, t.module, t.param, R(MODULES[t.m.type].params[t.param][1] + 1)); }, setting: () => u.value(null, F.SET, 2 + R(6), 0, R(2)), variation: () => u.variation(R(8)), copyVariation: () => u.copyVariation([R(8)]), name: () => u.change(null, (p) => { p.name = `Patch ${R(99)}`; }), mode: () => { const l = u.patch.areas.flatMap((a, i) => a.modules.filter((m) => MODULES[m.type].modes.length).map((m) => [i, m.index])); if (l.length) { const [a, i] = l[R(l.length)]; u.change(null, (p) => { const m = p.areas[a].modules.find((x) => x.index === i), M = MODULES[m.type]; m.values[M.params.length] = R(M.modes[0][1].length); }); } },
    knob: () => { const t = any(u.patch); if (t) u.change(null, (p) => assign.knob(p, { area: t.area, module: t.module, param: t.param }, R(120))); }, control: () => { const t = any(u.patch); if (t) u.change(null, (p) => assign.control(p, t, 20 + R(80))); }, morph: () => { const t = any(u.patch); if (t) u.change(null, (p) => assign.morph(p, t, R(8), R(200) - 100)); },
    head: () => u.change(null, (p) => { p.head.voices = 1 + R(32); p.head.mono = R(3); p.head.category = R(16); p.head.cables = R(128); }), text: () => u.change(null, (p) => { p.text = `note ${R(999)}`; }), move: () => u.change(null, (p) => { const A = p.areas[1]; if (A.modules.length) { const m = A.modules[R(A.modules.length)]; m.x = 1 + m.index; } }), color: () => u.change(null, (p) => { const A = p.areas[R(2)]; if (A.modules.length) A.modules[R(A.modules.length)].color = R(25); }), undo: () => u.step(true), redo: () => u.step(false),
  }; const names = Object.keys(moves); return () => { const k = names[R(names.length)]; moves[k](); return k; };
}
/** Where two plain values differ, shortly. */
export function unlike(a, b, at = '', out = []) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out; if (a && b && typeof a === 'object' && typeof b === 'object' && Object.keys(a).length === Object.keys(b).length) { for (const k of Object.keys(a)) unlike(a[k], b[k], `${at}.${k}`, out); } else out.push(`${at}: ${JSON.stringify(a)?.slice(0, 160)} | ${JSON.stringify(b)?.slice(0, 160)}`); return out;
}
