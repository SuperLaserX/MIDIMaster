// A Nord Modular device as the app opens it (the real GenericContext), on fake ports: `handle(bytes) -> replies`.
import { Emitter } from '../../js/core/emitter.js';
import { GenericContext } from '../../js/devices/generic/module.js';
import { Unit } from '../../js/devices/defs/clavia-nordmodular-unit.js';

export async function openUnit(def, handle, { timeout = 400, delay = 0 } = {}) {
  const sent = [], errors = [], saved = [];
  const transport = Object.assign(new Emitter(), {
    input: { name: 'PC' }, output: { name: 'PC' },
    send(b) { sent.push([...b]); for (const r of handle(Uint8Array.from(b)) || []) setTimeout(() => this.emit(r[0] === 0xf0 ? 'sysex' : 'midi', Uint8Array.from(r)), delay); },
  });
  const host = {
    demo: false, transport, useTransport() {}, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: timeout, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async (e) => { saved.push(e); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'clavia-nordmodular', model: 'Nord Modular', sysex: '33' }, def); g.client.s.minGap = 0;
  const u = Unit.of(g, def._test.model); def._test.state.unit = u; return { g, u, sent, errors, saved, transport };
}
export const rest = (ms = 30) => new Promise((r) => setTimeout(r, ms));
