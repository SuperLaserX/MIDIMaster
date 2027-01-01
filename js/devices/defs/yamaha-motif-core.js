// What the Yamaha Motif units share as editor definitions, whatever their SysEx blocks are: reading an object in the unit's mode, reading again after
// a change that loads others, memories, whole sends, dumps and what the messages of a file are. The ES line: yamaha-motif-device.js; the MOX and
// what came after it: yamaha-xs-device.js.
import { HEAD, FOOT } from './yamaha-motif-format.js';
import { loadObject } from '../generic/objects.js';

const MODE = [0x0a, 0, 1], PART = [0x0d, 0, 0], TIMEOUT = 4000, BURST = 16, MODE_GAP = 400, PLAY_GAP = 300;
export const number3 = (i) => String(i + 1).padStart(3, '0');
export const tabs = (...list) => list.map(([key, label]) => ({ key, label }));

/**
 * spec: as motifDevice takes it (its banks, modes, unitSetup ...), with needsMode: objects whose memories answer in their mode only, on a unit where
 * the others answer in every mode; toPart: a unit without modes whose voice messages reach the part selected before; port: the place of the MIDI connection in the system settings. WORD: what the unit calls each object;
 * mixMode: the name of the mode of the mixing.
 */
export function motifCore(spec, { F, WORD, mixMode }) {
  const { name } = spec, port = spec.port ?? 0x19, any = (key) => !!spec.anyMode && !spec.needsMode?.includes(key);

  // ---------------------------------------------------------------- reading
  const isFoot = (raw) => { const x = F.parseBulk(raw); return !!x && x.addr[0] === FOOT; };
  /** The message that puts the unit in the mode of an object, on units that take one. */
  const recall = ([msb, lsb], i, ctx) => [[0xb0 | ctx.channel, 0, msb], [0xb0 | ctx.channel, 32, lsb], [0xc0 | ctx.channel, i]];
  const toMode = (key, ctx, modes = spec.modes) => (spec.toPart ? (key === 'voice' || key === 'drum' ? [F.change(ctx, PART, [(ctx.channel ?? 0) & 15])] : []) : modes?.[key] === undefined ? [] : [F.change(ctx, MODE, [modes[key]])]), readModes = { ...spec.modes, ...spec.readModes };
  async function read(api, key, header, mode) {
    opened(api);
    const now = header === F.KIND[key].header, change = now || !any(key) ? toMode(key, api.ctx, readModes) : [];
    if (now && !spec.keepEdits) for (const m of change) await api.send(m);
    const foot = [FOOT, ...header].join();
    const request = (timeout) => api.g.client.request(Uint8Array.from(F.ask(api.ctx, [HEAD, ...header])), { collect: (_m, raw) => !!F.parseBulk(raw), match: () => false, complete: (list) => F.parseBulk(list.at(-1).raw ?? list.at(-1))?.addr.join() === foot, timeout, quiet: TIMEOUT });
    let r;
    try {
      if (!spec.keepEdits || !change.length) r = await request(TIMEOUT);
      else try { r = await request(1200); } catch (err) {
        if (!api.g.askedReads) throw err;
        for (const m of change) await api.send(m);
        r = await request(TIMEOUT);
      }
    } catch (err) { throw new Error(spec.toPart && now && key !== 'performance' && key !== 'remote' ? `No answer: part ${(api.ctx.channel & 15) + 1} of the ${name} has to play a ${key === 'drum' ? 'drum' : 'normal'} voice. (${err.message})` : now && key === 'drum' ? `No answer: select a drum voice on the ${name} and try again. (${err.message})` : any(key) && !now ? `No answer from the ${name}. (${err.message})` : `No answer: put the ${name} in ${mode} mode and try again. (${err.message})`); }
    const o = F.objectsIn(r.messages.map((m) => m.raw ?? m)).find((x) => x.key === key);
    if (!o?.whole) throw new Error('The dump arrived incomplete.');
    return o.data;
  }
  const PORT = new WeakMap(); // objectData -> the MIDI connection the unit had when its system was read: a whole send leaves it
  async function readSystem(api) {
    opened(api);
    const d = F.init('system');
    for (const b of F.KIND.system.blocks) {
      const r = await api.g.client.request(Uint8Array.from(F.ask(api.ctx, b.addr)), { match: (_m, raw) => { const x = F.parseBulk(raw); return !!x && x.addr.join() === b.addr.join() && x.data.length === b.len; }, timeout: TIMEOUT });
      d.set(F.parseBulk(r.raw ?? r).data, b.at);
    }
    if (api.ctx.data) PORT.set(api.ctx.data, d[port]);
    return d;
  }

  // Some changes load others on the unit (a part's program its voice's settings, Assign A / B the setting it moves): the page reads again.
  const OPEN = new WeakMap(); // ctx.data -> { g, timers }
  const opened = (api) => { if (api.g?.objectData && !OPEN.has(api.g.objectData)) OPEN.set(api.g.objectData, { g: api.g, timers: {} }); };
  function readAgain(ctx, key) {
    const o = OPEN.get(ctx?.data);
    if (!o) return;
    clearTimeout(o.timers[key]);
    o.timers[key] = setTimeout(() => {
      o.g.setBusy?.(1, 'Reading the unit');
      loadObject(o.g, o.g.def.objects.find((x) => x.key === key)).catch((err) => o.g.error?.(err, 'Read again')).finally(() => o.g.setBusy?.(0));
    }, 500);
  }

  // ---------------------------------------------------------------- objects
  /** The current sound of an object goes whole, in its mode. */
  const send = (key) => (d, ctx) => [...toMode(key, ctx), ...F.toMessages(key, ctx, d, F.KIND[key].header)];
  /**
   * An object of the definition. o: its page; more: { params, sendParam(param, value, data, ctx), init(), startEffect(slot, data, at): puts in the
   * settings of an effect whose type changed on the unit, groups: notes and graphs of the groups }.
   */
  function object(key, o, more) {
    const { params } = more, part = spec.toPart && toMode(key, {}).length > 0, sendParam = !part ? more.sendParam : (p, v, d, ctx) => { const m = more.sendParam(p, v, d, ctx); return [...toMode(key, ctx), ...(Array.isArray(m[0]) ? m : [m])]; }, header = F.KIND[key].header, whole = (d, ctx) => F.toMessages(key, ctx, d, header), used = new Set(params.map((p) => p.section));
    return {
      key, size: F.KIND[key].size, cols: 3, init: more.init, params,
      sendParam: (p, v, d, ctx) => { if (p.loads) readAgain(ctx, key); return sendParam(p, v, d, ctx); },
      toSyx: whole, fromSyx: (msgs) => { const x = F.objectsIn(msgs).find((q) => q.key === key); return x ? x.data : null; },
      receive: (raw, d) => { // changes made on the unit; dumps are read by request only (an edit buffer and a memory look alike)
        const m = F.parseChange(raw), n = m && F.receive(key, raw, d);
        if (!n) return null;
        const b = F.KIND[key].blocks.find((q) => q.addr.join() === [m.addr[0], m.addr[1], m.addr[2]].join()), t = b && params.find((p) => p.effectType && p.offset === b.at);
        if (t && (n[b.at] !== d[b.at] || n[b.at + 1] !== d[b.at + 1])) more.startEffect(t.effectType, n, b.at);
        return n;
      },
      ...(header ? { name: F.nameOf(key), setName: F.setName(key), nameField: { length: F.nameLen, label: `${o.label} name`, get: F.nameOf(key), set: F.setName(key), help: `${F.nameLen} characters: letters, digits, signs and spaces.`, send: !part ? F.nameChanges(key) : (d, ctx, before) => { const l = F.nameChanges(key)(d, ctx, before); return l.length ? [...toMode(key, ctx), ...l] : l; } } } : {}),
      ...o, sections: o.sections.filter((s) => used.has(s.key) || s.key === o.kit?.section), groupInfo: { ...more.groups, ...o.groupInfo },
    };
  }
  /** The memories of an object: banks [[id, label, high byte of the header, how many, may be stored, first number, played]]. played: the unit
   * sends such a memory only as the sound that plays, so it is selected first ([bank select MSB, LSB]). */
  function slots(key, banks, mode, more = {}) {
    const of = (b) => banks.find((x) => x[0] === b), at = (b, i) => [of(b)[2], (of(b)[5] ?? 0) + i];
    return {
      label: more.label, banks: banks.map((b) => [b[0], b[1]]), count: (b) => of(b)?.[3] ?? 0, slotLabel: (_b, i) => number3(i), name: F.nameOf(key), writable: (b) => !!of(b)?.[4], namesOnOpen: false, namesSwitch: (b) => !!of(b)?.[6],
      fetch: async (api, b, i) => {
        const x = of(b)[6];
        if (!x) return read(api, key, at(b, i), mode);
        await api.send([...toMode(key, api.ctx), ...recall(x, i, api.ctx)]);
        await new Promise((r) => { setTimeout(r, PLAY_GAP); });
        return read(api, key, F.KIND[key].header, mode);
      }, store: (b, i, ctx, d) => F.toMessages(key, ctx, d, at(b, i)),
      ...(more.playEdit ? { play: async (api, b, i) => { const d = await read(api, key, at(b, i), mode); await api.send(send(key)(d, api.ctx)); } } : {}), // no program change: the memory into the edit buffer
      note: () => `${any(key) ? '' : `Reading ${toMode(key, {}).length ? 'puts the unit in' : 'needs'} ${mode} mode${toMode(key, {}).length ? '' : ' on the unit'}; Store works in every mode. `}${banks.some((b) => b[6]) ? `The ${name} sends a ${banks.every((b) => b[4] || b[6]) ? 'preset' : `sound of ${banks.filter((b) => b[6]).map((b) => b[1]).join(' and ')}`} only while it plays: reading one selects it there, and a sound edited there and not stored is lost. ` : ''}${more.note ?? ''}`.trim(), ...more.own,
    };
  }
  const select = (list) => (b, i, ctx) => { const x = list.find((q) => q.bank === b); return recall([x.msb, x.lsb], i, ctx); };
  const modeNote = (mode, key) => (spec.toPart ? (key === 'voice' || key === 'drum' ? `It is the voice of the part with the number of this editor's channel; Read and Send select that part on the ${name}.` : '') : spec.modes?.[key] !== undefined ? `Read and Send put the ${name} in ${mode} mode${spec.keepEdits ? '; a sound edited there and not stored is lost' : ''}.` : `The ${name} takes and sends it in ${mode} mode only.`);
  /** The system settings as they go whole: the connection in use stays. */
  const buildSystem = (d, ctx) => { const out = Uint8Array.from(d), was = ctx?.data && PORT.get(ctx.data); if (was !== undefined) out[port] = was; return F.toMessages('system', ctx, out, null); };

  /** The definition. NAMED: { object: [its banks, their word] }; simulate() a simulated unit. */
  function definition({ NAMED, objects, simulate }) {
    // ---------------------------------------------------------------- dumps and files
    F.id = spec.id; F.memories = Object.fromEntries(Object.entries(NAMED).map(([k, [banks]]) => [k, banks])); // for the file pages
    const mine = (raw) => !!F.parseBulk(raw), feet = (n) => (got) => got.filter(isFoot).length >= n;
    const steps = [], more = (spec.moreBlocks ?? []).map(([label, addrs]) => ({ label, addrs, has: (x) => addrs.some((a) => a.join() === x.addr.join()) })); // blocks without an editor: kept as they are
    F.KIND.system.blocks.forEach((b) => steps.push({ label: `System ${b.base}`, group: 'System', entry: 'System', seconds: 0.1, expect: 1, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.ask(ctx, b.addr), accept: (raw) => F.parseBulk(raw)?.addr.join() === b.addr.join() }));
    for (const [key, mode, kinds] of [['voice', 'Voice', (b) => b[4]], ['drum', 'Voice', (b) => b[4]], ['performance', 'Performance', () => true], ['mixing', mixMode, () => true], ['master', 'Master', () => true], ['remote', 'any', () => true], ['voice', 'Voice', (b) => !b[4]], ['drum', 'Voice', (b) => !b[4]]].filter(([k]) => NAMED[k])) {
      const [banks, what] = NAMED[key], size = F.toMessages(key, {}, F.init(key), F.KIND[key].header).reduce((a, m) => a + m.length, 0), burst = key === 'drum' ? 4 : BURST;
      for (const b of banks.filter((q) => kinds(q) && !q[6])) for (let i = 0; i < b[3]; i += burst) {
        const n = Math.min(burst, b[3] - i), entry = `${what}, ${b[1]}`;
        steps.push({ label: `${entry} ${number3(i)}-${number3(i + n - 1)}`, group: `${b[4] ? what : `Preset ${what.toLowerCase()}`}${any(key) ? '' : ` (${mode} mode)`}`, optional: true, entry, seconds: n * size / 3000, expect: feet(n), timeout: TIMEOUT, bytes: (ctx) => [...(any(key) ? [] : toMode(key, ctx)), ...Array.from({ length: n }, (_, k) => F.ask(ctx, [HEAD, b[2], (b[5] ?? 0) + i + k]))], accept: mine });
      }
    }
    for (const q of more) steps.push({ label: q.label, group: q.label, optional: true, entry: q.label, seconds: q.addrs.length * 0.05, expect: q.addrs.length, timeout: TIMEOUT, bytes: (ctx) => q.addrs.map((a) => F.ask(ctx, a)), accept: (raw) => { const x = F.parseBulk(raw); return !!x && q.has(x); } });
    const EDIT = { 0x0f: 'voice', 0x2f: 'drum', 0x4f: 'performance', 0x5f: 'mixing', 0x7f: 'master', 0x6f: 'remote' };
    function libraryItems(msgs) {
      const out = [], system = { key: 'system', label: 'System', name: '', object: 'system', msgs: [] };
      let cur = null;
      msgs.forEach((m, i) => {
        const x = F.parseBulk(m);
        if (x?.addr[0] === HEAD) { cur = { key: `object-${i}`, label: 'Other data', name: '', object: null, msgs: [m], header: x.addr.slice(1) }; out.push(cur); return; }
        if (cur && x) { cur.msgs.push(m); if (x.addr[0] === FOOT) cur = null; return; }
        if (x && F.KIND.system.by.has(x.addr.join())) { if (!system.msgs.length) out.push(system); system.msgs.push(m); return; }
        const q = x && more.find((y) => y.has(x)), there = q && out.find((y) => y.key === q.label);
        if (there) { there.msgs.push(m); return; }
        if (q) { out.push({ key: q.label, label: q.label, name: '', object: null, msgs: [m] }); return; }
        out.push({ key: `other-${i}`, label: 'Other message', name: '', object: null, msgs: [m] });
      });
      for (const it of out.filter((q) => q.header)) {
        const o = F.objectsIn(it.msgs)[0], [hi, lo] = it.header;
        delete it.header;
        if (!o) continue;
        if (o.filled) it.msgs = F.toMessages(o.key, { deviceId: it.msgs[0][2] & 15 }, o.data, [hi, lo]).map((m) => Uint8Array.from(m));
        const bank = NAMED[o.key]?.[0].find((b) => b[2] === hi && lo >= (b[5] ?? 0) && lo < (b[5] ?? 0) + b[3]);
        Object.assign(it, { object: o.key, key: `${o.key}-${hi}-${lo}-${it.key}`, name: !NAMED[o.key] ? '' : (objects.find((q) => q?.key === o.key)?.name ?? F.nameOf(o.key))(o.data), label: bank ? `${bank[1]} ${number3(lo - (bank[5] ?? 0))}` : EDIT[hi] ? `Current ${WORD[o.key].toLowerCase()}` : WORD[o.key] });
        if (bank) { it.bank = bank[0]; it.slot = lo - (bank[5] ?? 0); it.key = `${o.key}-${hi}-${lo}`; }
      }
      return out;
    }
    const known = (a) => more.some((q) => q.has({ addr: a })) || a[0] === HEAD || a[0] === FOOT || Object.values(F.KIND).some((k) => k.blocks.some((b) => b.addr[0] === a[0] && b.addr[1] === a[1] && a[2] >= b.addr[2] && a[2] < b.addr[2] + b.len));
    const isOwn = (raw) => { const x = F.parseBulk(raw) ?? F.parseChange(raw); return !!x && known(x.addr); };
    const memories = Object.values(NAMED).flatMap(([b]) => b.filter((q) => q[4]).map((q) => q[2]));

    return {
      coverage: spec.coverage, sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, minGap: 2,
      gapAfter: (raw) => (raw[0] === 0xf0 && (raw[2] & 0xf0) === 0x10 && raw[F.H] === MODE[0] && !spec.toPart ? MODE_GAP : raw[0] === 0xf0 && raw[F.H + 2] === FOOT && memories.includes(raw[F.H + 3]) && !(raw[2] & 0xf0) ? 40 : 0), // a sound just stored
      unitSetup: spec.unitSetup, recognise: isOwn, isOwn, isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && [0x20, 0x30].includes(raw[2] & 0xf0) && F.model.every((v, i) => raw[3 + i] === v),
      simulate,
      requests: [
        ...F.KIND.system.blocks.slice(0, 1).map((b) => ({ label: 'System', bytes: (ctx) => F.ask(ctx, b.addr) })), ...[['voice', 'Voice'], ['drum', 'Voice'], ['performance', 'Performance'], ['mixing', mixMode], ['master', 'Master']].filter(([k]) => F.KIND[k]).map(([k, mode]) => ({ label: `Current ${WORD[k].toLowerCase()}${spec.toPart ? '' : ` (${mode} mode)`}`, bytes: (ctx) => F.ask(ctx, [HEAD, ...F.KIND[k].header]) })),
      ],
      fullDump: steps, libraryItems, objects: objects.filter(Boolean), format: F,
      pages: spec.pages, readFile: spec.readFile,
    };
  }
  return { read, readSystem, readAgain, toMode, send, object, slots, select, modeNote, buildSystem, definition };
}
