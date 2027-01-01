// The editor of a Nord with the SysEx protocol of clavia-nord-sysex.js: programs with names in one list, an edit buffer,
// requests for both. A model gives its data, controls, translator and demo unit (clavia-nordelectro3-def.js).
import * as S from './clavia-nord-sysex.js';

const ANY = 0x7f; // the OS takes every id and answers with this one
const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const noReply = (err) => /no (reply|answer|response)|timed? ?out/i.test(err?.message || '');

/**
 * o: {name, os, code (model byte), count, bank (programs on one page of the unit), placeOf(n), format, data: {SIZE, CHARS, init(name), nameOf,
 * withName, decode(parts), encodeEdit(id, code, d), encodeStored(id, code, n, d)}, ccOf(d, id) -> controller, [controller, channel offset] or null,
 * toCc(id, value), applyController(d, cc, v, offset), params, sections, layout, groupInfo, translate, simulate, unitSetup, usage, coverage, multi}
 * An organ with a MIDI channel for each manual: channels (how many, from the page's on), ccsOf(id, value) -> the values to send in turn.
 * An older form of the messages: wire {parts(m) -> {stored, number, ...} or null, askEdit(), askStored(n)}. No names: nameField false. Also actions, gapAfter.
 */
export function nordDef(o) {
  const { data: D, code, placeOf } = o;
  const parts = (m) => { const p = !S.crcOk(m) ? null : o.wire ? o.wire.parts(m) : S.readProgram(m, code); return p && (o.wire || p.format === o.format) ? p : null; };
  const isProgram = (m) => m?.[0] === 0xf0 && !!parts(m);
  const isEdit = (m) => m[6] === S.EDIT && isProgram(m), isStored = (m, n) => m[6] === S.STORED && isProgram(m) && (n == null || parts(m).number === n);
  const decode = (m) => D.decode(parts(m));
  const ask = (msg, data) => S.message(ANY, code, S.SERVICE, msg, data);
  const askEdit = o.wire?.askEdit ?? (() => ask(S.ASK_EDIT, [0])), askStored = o.wire?.askStored ?? ((n) => ask(S.ASK_STORED, [0, n]));
  const edit = (d) => D.encodeEdit(ANY, code, d);
  const isOwn = (m) => m[0] === 0xf0 && m[1] === 0x33 && m[3] === code;
  const isAsk = (m) => isOwn(m) && ((m[4] === S.SERVICE && [S.CONTROLLERS, S.ASK_EDIT, S.ASK_STORED].includes(m[6])) || (m[4] === S.SYSTEM && m.length < 12));

  // an empty program gives no answer: the edit buffer is asked for then, to tell it from a unit that is not there
  const stored = async (api, n) => {
    try { return await api.request(askStored(n), (r) => isStored(r, n), decode); } catch (err) {
      if (!noReply(err)) throw err;
      await api.request(askEdit(), isEdit, () => true);
      return null;
    }
  };
  const program = {
    key: 'program', page: 'Program', icon: '♫', label: 'Program', size: D.SIZE, init: () => D.init('Init'), params: o.params, cols: 3, autoLoad: true,
    sections: o.sections, layout: o.layout, groupInfo: o.groupInfo,
    name: D.nameOf, ...(o.nameField === false ? {} : { nameField: { length: 16, chars: D.CHARS, get: D.nameOf, set: D.withName, help: 'Up to 16 characters. The unit\'s display does not show them.', ...o.nameField, send: (d) => edit(d) } }),
    note: 'Changes are heard at once; use Store to keep them.',
    request: askEdit, match: isEdit, decode,
    sendParam: (p, v, d, ctx) => {
      const at = o.ccOf(d, p.id), [cc, more] = Array.isArray(at) ? at : [at, 0];
      if (cc == null) return edit(d);
      const all = (o.ccsOf?.(p.id, v) ?? [o.toCc(p.id, v)]).map((x) => [0xb0 | ((chan(ctx) + more) & 15), cc, x]);
      return all.length > 1 ? all : all[0];
    },
    sendAll: { label: 'Send to the edit buffer', title: 'Send the whole program (heard at once, not stored)', ...(o.sendMemory === undefined ? {} : { memory: o.sendMemory }), build: edit },
    receive: (raw, data, ctx) => {
      if (raw[0] === 0xf0) return isEdit(raw) ? decode(raw) : null;
      const more = ((raw[0] & 15) - chan(ctx)) & 15;
      if ((raw[0] & 0xf0) !== 0xb0 || more >= (o.channels ?? 1)) return null;
      const d = Uint8Array.from(data);
      return o.applyController(d, raw[1], raw[2], more) ? d : null;
    },
    toSyx: edit,
    fromSyx: (msgs) => { const m = msgs.find(isProgram); return m ? decode(m) : null; },
    actions: [{ label: 'Init', title: 'Start from a plain organ (not sent until you change something or press Send)', run: (api) => api.setData(D.init('Init')) }, ...(o.actions ?? [])],
    ...(o.multi ? { multi: o.multi } : {}),
    slots: {
      label: 'Programs', banks: [[0, 'Programs']], count: o.count, slotLabel: (_b, i) => placeOf(i), name: D.nameOf, needs: 'reply',
      fetch: async (api, _b, i) => { const d = await stored(api, i); if (!d) throw new Error(`Program ${placeOf(i)} is empty.`); return d; },
      fetchName: async (api, _b, i) => { const d = await stored(api, i); return d ? D.nameOf(d) || '(no name)' : '(empty)'; },
      recall: (_b, i, ctx) => [[0xc0 | chan(ctx), i]],
      store: (_b, i, _ctx, d) => D.encodeStored(ANY, code, i, d),
      note: `${o.bank ? `${o.bank} programs on each page, as on the unit. ` : ''}Store needs Memory Protect Off on the unit.`,
    },
    generator: true, category: o.translate.category, toCommon: o.translate.toCommon, fromCommon: o.translate.fromCommon,
  };

  return {
    simulate: o.simulate,
    sysex: { manufacturer: [0x33], model: [code], deviceIdDefault: ANY },
    deviceId: false, identity: false,
    minGap: 5,
    // measured in the emulator: a program change is done after 50 to 100 ms, and a request before that gets the old
    // program; dumps are lost at no speed. Some room for a slower unit, and for its flash memory
    gapAfter: o.gapAfter ?? ((b) => ((b[0] & 0xf0) === 0xc0 ? 200 : b[0] !== 0xf0 ? 0 : b[6] === S.STORED && b.length > 20 ? 150 : b[6] === S.EDIT && b.length > 20 ? 60 : 0)),
    unitSetup: o.unitSetup,
    recognise: isProgram, isOwn, isRequest: isAsk,
    describe: (raw) => {
      if (!isOwn(raw)) return null;
      if (isProgram(raw)) return `${o.name} program ${raw[6] === S.STORED ? placeOf(parts(raw).number) : '(edit buffer)'}`;
      if (raw[4] === S.SYSTEM && raw[6] === 1 && raw.length > 18) return `${o.name} OS ${((raw[15] * 128 + raw[16]) / 100).toFixed(2)}`;
      return isAsk(raw) ? `${o.name} request` : null;
    },
    libraryItems: (msgs) => msgs.flatMap((m, i) => {
      if (!isProgram(m)) return [];
      const d = decode(m);
      return [{ key: String(i), label: m[6] === S.STORED ? `Program ${placeOf(parts(m).number)}` : 'Program', name: D.nameOf(d), object: 'program', data: d, msgs: [m] }];
    }),
    skipOnSend: (raw) => (isAsk(raw) ? 'requests' : null),
    sendQuestion: (msgs) => {
      const n = new Set(msgs.filter((m) => isStored(m)).map((m) => parts(m).number)).size;
      return n ? { title: 'Store', ok: 'Send', text: `This replaces ${n === 1 ? '1 program' : `${n} programs`} in the unit's memory.`, more: 'Save the unit\'s own first: Complete dump. Memory Protect must be Off on the unit.' } : null;
    },
    fullDump: [
      { label: 'Edit buffer', expect: 1, timeout: 3000, seconds: 0.2, bytes: askEdit, accept: isEdit },
      ...Array.from({ length: o.count }, (_, n) => ({ label: `Program ${placeOf(n)}`, entry: 'Programs', expect: 1, timeout: 600, silentOk: true, seconds: 0.15, bytes: () => askStored(n), accept: (r) => isStored(r, n) })),
    ],
    objects: [program],
    requests: [{ label: 'OS version', bytes: () => S.message(ANY, code, S.SYSTEM, 0, [], 0), needs: 'reply' }],
    usage: o.usage, coverage: o.coverage,
  };
}
