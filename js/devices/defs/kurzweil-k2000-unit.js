// What the K2000's own pages (Objects, Samples, Songs, Disk Import) and its front panel get besides the generic editor's context:
// the family's tools (kurzweil-k2500-unit.js: the client on the editor's own message queue, lists, free memory, Sample Dumps), the
// names and memory read so far, and the way from an object in a list to its editor page.

import { Emitter } from '../../core/emitter.js';
import { unitTools } from './kurzweil-k2500-unit.js';
import { isK2, parse } from './kurzweil-k2000-protocol.js';
import { sdsRequestNumber } from './kurzweil-k2000-sds-ids.js';
import { ROM_KEYMAPS } from './kurzweil-k2000-romkeymaps.js';
import { T } from './kurzweil-k2000-types.js';
import { NAMES, KEY, RAM } from './kurzweil-k2000-params.js';
import { slotOf } from './kurzweil-k2-engine.js';

const kept = new WeakMap();
let shown = null; // the editor that is open: a store asks it to read the free memory again

/** The K2000's tools for the open editor g: one set for all pages. */
export function k2Of(g) { if (!kept.has(g)) kept.set(g, make(g)); shown = g; return kept.get(g); }
/** Reads the free memory again, a moment after a change made by the editor pages. */
export function memoryChanged() { const g = shown; if (g && !g.destroyed) setTimeout(() => { if (!g.destroyed && g.connected && !g.job && !g.client.hold) k2Of(g).refreshMemory(); }, 1200)?.unref?.(); }

function make(g) {
  const K = unitTools(g, { name: 'K2000', id: 'kurzweil-k2000' }, { NAMES: { ...NAMES, [T.KEYMAP]: ROM_KEYMAPS } }), { client } = K, own = new Emitter(), heard = new Emitter();
  client.on = own.on.bind(own); client.emit = own.emit.bind(own); // 'panel': a button pressed from here
  const infos = new Map(); let holding = null, open = null;
  const answers = () => !!g.connected && !!g.online;
  Object.defineProperties(K, {
    host: { get: () => g.host }, transport: { get: () => g.transport }, demo: { get: () => g.demo }, connected: { get: () => !!g.connected },
    settings: { get: () => ({ deviceId: g.client.s.deviceId ?? 0, minGap: g.client.s.minGap, timeout: g.client.s.timeout }) },
    /** True while something else has the connection: the front panel asks nothing then. */
    exclusive: { get: () => !!(g.host.exclusive || g.client.hold || g.job || K.busy), set: (v) => { if (v) { holding = 'A sample is being sent or read. Wait until it is done.'; g.client.hold = holding; } else if (holding) { if (g.client.hold === holding) g.client.hold = null; holding = null; } } },
  });
  Object.assign(K, {
    memoryNow: null, infos, on: heard.on.bind(heard), emit: heard.emit.bind(heard), answers,
    nameOf: (type, id) => infos.get(`${type}:${id}`)?.name,
    /** What a list says of an object: kept, and shown by name wherever a page names it. */
    rememberInfo(i) {
      infos.set(`${i.type}:${i.id}`, { name: i.objName, size: i.size, inRam: i.inRam });
      if (i.inRam && i.size > 0) RAM.add(`${i.type}:${i.id}`); else RAM.delete(`${i.type}:${i.id}`);
      const key = KEY[i.type];
      if (key && i.size > 0 && i.id > 0 && i.id < 1000) g.setSlotName(key, ...slotOf(i.id), i.objName);
    },
    async refreshMemory() {
      try { K.memoryNow = await client.memory(); g.online = true; } catch { K.memoryNow = null; }
      g.renderStatus();
      return K.memoryNow;
    },
    /** Opens an object of the unit on its editor page. */
    openObject: (type, id) => open?.(type, id),
    setOpen(f) { open = f; },
    nav: (page, params) => g.nav(page, params),
    receive: (sds, id, sub, onProgress) => sds.receive(sdsRequestNumber(id, sub), onProgress),
  });
  g.client.on('unsolicited', (_m, raw) => { if (raw && isK2(raw)) { try { heard.emit('unsolicited', parse(Uint8Array.from(raw))); } catch { /* damaged */ } } });
  g.on('identity', (raw) => { if (raw) heard.emit('online', true); });
  return K;
}
