// The K2000's editor on its demo unit, in the small DOM: what the K2000 tests share. The unit answers over a transport as a cable does.

import def from '../../js/devices/defs/kurzweil-k2000.js';
import { k2Of } from '../../js/devices/defs/kurzweil-k2000-unit.js';
import { Emitter } from '../../js/core/emitter.js';
import { GenericContext, createGenericModule } from '../../js/devices/generic/module.js';
import { MainLibrary, KvStore, MemoryFolder } from '../../js/core/mainlib/store.js';
import { getDevice } from '../../js/devices/registry.js';

export const waitFor = async (pred, ms = 8000) => { for (let t = 0; t < ms && !pred(); t += 10) await new Promise((r) => setTimeout(r, 10)); return pred(); };
export const tag = (root, t) => root.findAll((e) => e.tagName === t);
export const button = (root, label) => tag(root, 'BUTTON').find((e) => e.textContent.trim() === label);
export const row = (root, text) => tag(root, 'TR').find((r) => r.textContent.includes(text));

/** A host with this unit on its transport; device: the kept settings of the device. */
export async function k2Host({ device = {}, connected = true, sim = def.simulate() } = {}) {
  const errors = [], sent = [], lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const transport = Object.assign(new Emitter(), {
    input: connected ? { name: 'x' } : null, output: connected ? { name: 'x' } : null,
    send(b) { sent.push(Uint8Array.from(b)); for (const r of sim.handle(Uint8Array.from(b)) || []) setTimeout(() => this.emit('sysex', Uint8Array.from(r)), 0); },
  });
  const settings = { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 500, bytesPerSecond: 1e6 }, inputs: { mappings: [] } }, update() {} };
  const host = {
    demo: false, transport, useTransport() {}, settings, setPorts() {}, connectPorts: async () => {}, rememberPorts() {},
    device: { value: device, update(v) { Object.assign(this.value, v); } }, setBusy() {}, setStatus() {}, setOnline() {}, nav() {},
    error: (e) => errors.push(e), shell: { real: { access: connected ? {} : null, ports: () => ({ inputs: [], outputs: [] }) }, settings, inputs: { on: () => () => {}, inputs: [], list: () => [], ports: () => [], status: () => [] }, on: () => () => {}, mainLibrary: async () => lib, navigate() {} },
  };
  return { host, transport, sim, errors, sent, lib };
}

/** The editor's context alone, without waits between messages. */
export async function k2Unit(o = {}) {
  const u = await k2Host(o), g = new GenericContext(u.host, getDevice('kurzweil-k2000'), def);
  g.client.s.minGap = 0; g.error = (e) => u.errors.push(e);
  return Object.assign(u, { g, def, mem: u.sim.unit, K: k2Of(g) });
}

/** The whole module as the shell opens it. */
export async function k2Module(o = {}) {
  const u = await k2Host(o), inst = await createGenericModule(getDevice('kurzweil-k2000'), def).create(u.host), g = inst.context;
  g.client.s.minGap = 0; g.error = (e) => u.errors.push(e);
  return Object.assign(u, { inst, g, def, mem: u.sim.unit, K: k2Of(g) });
}
