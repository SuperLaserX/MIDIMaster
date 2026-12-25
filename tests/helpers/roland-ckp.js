// What the tests of the Roland VR-760 and VK-88 share.
import assert from 'node:assert/strict';
import { readParam } from '../../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../../js/core/midi/roland.js';

export function tools(def) {
  const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
  const obj = (k, d = def) => d.objects.find((o) => o.key === k), parse = (m) => parseDt1(Uint8Array.from(m), T.MODEL), hex = (m) => parse(m).addr.map((x) => x.toString(16).padStart(2, '0')).join(' ');
  const par = (o, group, label, section) => { const p = o.params.find((x) => x.group === group && x.label === label && (!section || x.section === section)); assert.ok(p, `${group} ${label}`); return p; };
  const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx, p) ?? {}) });
  const fits = (p, d) => { const q = shown(p, d), v = readParam(d, p); return q.hidden || (q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max); };
  const split = (bytes) => { const out = []; for (let i = 0, a = 0; i < bytes.length; i++) if (bytes[i] === 0xf7) { out.push(Uint8Array.from(bytes.slice(a, i + 1))); a = i + 1; } return out; };
  const everyByte = () => {
    for (const o of def.objects.filter((x) => T.BUILT[x.key])) {
      const d = o.init(), seen = new Uint8Array(o.size);
      for (const p of o.params) {
        for (let i = 0; i < (p.nibbles || p.size || 1); i++) seen[p.offset + i]++;
        const q = shown(p, d);
        assert.ok(p.label && p.group && p.section && !/undefined|null/.test(p.label + q.label), `${o.key} ${p.key} ${p.label}`);
        assert.ok(fits(p, d), `${o.key} ${p.key} ${p.label} ${readParam(d, p)}`);
        if (q.options) assert.ok(q.options.every(([, s]) => s && !/undefined|null/.test(s)), `${o.key} ${p.key}`);
        if (q.options && !p.get && !p.hidden && !q.hidden && p.fxParam === undefined && !p.dynamic) assert.equal(q.options.length, q.max - q.min + 1, `${o.key} ${p.key} ${p.label}: a text for every value`);
        if (q.format && !q.hidden) for (const x of [q.min, readParam(d, p), q.max]) assert.doesNotMatch(String(q.format(x)), /undefined|NaN/, `${o.key} ${p.key} ${x}`);
      }
      assert.ok([...seen].every((n) => n === 1), `${o.key}: byte ${[...seen].findIndex((n) => n !== 1)}`);
    }
  };
  const ownPlaces = () => {
    for (const o of def.objects.filter((x) => T.BUILT[x.key])) {
      const d = o.init(), places = T.BUILT[o.key].parts.map((p) => [p.address, p.address + p.size]);
      for (const p of o.params) if (!p.hidden) { const m = parse(p.send(readParam(d, p), ctx, d)), a = addrToInt(m.addr); assert.ok(m.ok && places.some(([x, y]) => a >= x && a + m.data.length <= y), p.key); }
      if (o.sendAll) assert.equal(o.sendAll.memory, false);
    }
  };
  return { ctx, obj, parse, hex, par, shown, fits, split, everyByte, ownPlaces };
}
/** The editor connected to its simulator. */
export async function connect(def, id, model) {
  const { GenericContext } = await import('../../js/devices/generic/module.js'), { objectApi } = await import('../../js/devices/generic/objects.js'), errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; const reply = tr?._reply; if (reply) tr._reply = (b) => reply.call(tr, b, 0); },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id, model, sysex: '41' }, def);
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); await done;
  return { g, errors, api: (k) => Object.assign(objectApi(g, def.objects.find((o) => o.key === k)), { toast: () => {} }) };
}
