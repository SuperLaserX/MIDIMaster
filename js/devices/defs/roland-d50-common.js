// Roland D-50, D-550 and D-05: one patch format (448 bytes, model 14h, 3-byte addresses), one editor. The layout, long
// names and lists are the V-Synth XT VC-1's (roland-vsynthxt-vc1.js, which holds a D-50); ranges and value texts were
// checked against the D-550's and the D-05's own OS (docs/devices/roland-d50.md, tests/roland-d50-emu.test.js).
//
// What differs:
//   D-50     RQ1 / DT1 reach the temporary patch only; the memory goes only as a whole (roland-d50-memory.js)
//   D-550    the same, plus DT1 00 20 00 = 00 00: write the temporary patch into the selected internal patch;
//            chase, portamento and separate switches are in the patch (28h-2Ah)
//   D-05     as the D-550's patch, without its store command; 14 banks by bank select 87 / 0-13. "The memory" is the user
//            bank that is selected: only its bulk dump and load reach it (its OS answers no RQ1 / DT1 there)

import {
  params as VC1_PARAMS, BLOCKS, MODEL, PATCH_SIZE, TEMP, MEMORY, REVERB, patchNo, rq1Msg, nameOf, toneName, writeName,
  patchDefaults as vc1Defaults, parse, dt1s, assemble, baseOf, libraryItems, describe, receive, vc1NameField, decodeText,
} from './roland-vsynthxt-vc1.js';
import { LISTS, CHARSET } from './roland-vsynthxt-vc1-fw.js';
import { vc1Translator } from './roland-vsynthxt-vc1-translate.js';
import { reverbObject, demoTypes, putType, typeOf, typeName, growing } from './roland-d50-reverb.js';
import { D05_PRESET_NAMES } from './roland-d05-presets.js';
import { readMemory, sendMemory, memoryFile, packets, packet, short, isD50, CMD, MEMORY_SIZE } from './roland-d50-memory.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { dt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';

const at3 = (a) => intToAddr(a, 3);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The unit's MIDI channel, 0-15: also the device ID of its SysEx (it has none of its own). */
const channelOf = (ctx) => (ctx.channel ?? 0) & 15;
export const STORE_ADDR = addrToInt([0x00, 0x20, 0x00]);

// types 1-16 and chorus types: the names of Roland's own list; 17-32 are memory, different in every unit
const REVERBS = ['Small Hall', 'Medium Hall', 'Large Hall', 'Chapel', 'Box', 'Small Metal Room', 'Small Room', 'Medium Room', 'Medium Large Room', 'Large Room', 'Single Delay (102 ms)',
  'Cross Delay (180 ms)', 'Cross Delay (224 ms)', 'Cross Delay (148-296 ms)', 'Short Gate (200 ms)', 'Long Gate (480 ms)'];
const CHORUSES = ['Chorus 1', 'Chorus 2', 'Flanger 1', 'Flanger 2', 'Feedback Chorus', 'Tremolo', 'Chorus Tremolo', 'Dimension'];
const STRUCTURES = ['S + S', 'S + S x S', 'P + S', 'P + S x P', 'S + P x S', 'P + P', 'P + P x P'];
/** Partial types of structure 1-7: P = PCM partial (no pulse width, no TVF). */
const TYPES = ['SS', 'SS', 'PS', 'PS', 'SP', 'PP', 'PP'];
const PCM_ONLY = new Set([0x07]);
const SYNTH_ONLY = new Set([0x06, 0x08, 0x09, 0x0a, 0x0b, 0x0c, ...Array.from({ length: 22 }, (_, i) => 0x0d + i)]);
const GROUPS = { 'TVF ENV Time': 'TVF ENV', 'TVF ENV Level': 'TVF ENV', 'TVA ENV Time': 'TVA ENV', 'TVA ENV Level': 'TVA ENV', 'P-ENV Time': 'P-ENV', 'P-ENV Level': 'P-ENV' };
const SWITCHES = [0x28, 0x29, 0x2a]; // chase, portamento, separate: not in a D-50
const SWITCH_NAMES = ['chase', 'portamento switch', 'separate switch'];
const VC1_EXTRA = [0x2b, 0x2c, 0x2d]; // the VC-1's own

function buildParams({ switches }) {
  const out = [];
  for (const p0 of VC1_PARAMS) {
    const off = p0.at & 0x3f;
    if (p0.block === 'pt' && (VC1_EXTRA.includes(off) || (!switches && SWITCHES.includes(off)))) continue;
    const p = { ...p0, group: GROUPS[p0.group] || p0.group };
    if (p0.block === 'pt') {
      if (off === 0x1e) p.options = Array.from({ length: 32 }, (_, i) => [i, `${i + 1} ${REVERBS[i] || '(in memory)'}`]);
      if (off === 0x27) p.help = 'The program change the unit sends when the patch is selected. Off: the patch\'s own number.';
      if (off === 0x26) p.help = 'Key modes SEP and SEP-S: the channel that plays the lower tone.';
    } else if (/c$/.test(p0.block)) {
      if (off === 0x0a) p.options = STRUCTURES.map((t, i) => [i, `${i + 1} ${t}`]);
      if (off === 0x0a) p.help = 'S: synthesizer partial, P: PCM partial, x: ring modulation.';
      if (off === 0x2a) p.options = CHORUSES.map((t, i) => [i, `${i + 1} ${t}`]);
      if (off === 0x0a) p.relayout = true;
    } else {
      if (off === 0x07) { p.max = 99; p.options = p0.options.slice(0, 100); }
      const structure = (p0.block[0] === 'u' ? 0x80 : 0x140) + 0x0a;
      const k = Number(p0.block[1]) - 1;
      const pcm = (d) => (TYPES[d?.[structure]] || 'SS')[k] === 'P';
      if (PCM_ONLY.has(off)) p.dynamic = (d) => ({ hidden: !pcm(d) });
      else if (SYNTH_ONLY.has(off)) p.dynamic = (d) => ({ hidden: pcm(d) });
    }
    p.send = (_v, ctx, data) => dt1(MODEL, channelOf(ctx), at3(TEMP + p.at), [data[p.offset]]);
    out.push(p);
  }
  return out;
}

const envelope = (prefix, { start = 0, end, bipolar = false, times = 5, levels }) => (ps) => {
  const key = (label) => ps.find((p) => p.label === `${prefix} ENV ${label}` || p.label === `${prefix}-ENV ${label}`)?.key;
  const t = Array.from({ length: times }, (_, i) => key(`Time ${i + 1}`));
  const l = [...levels.map((x) => key(x)), key(end)];
  if ([...t, ...l].some((x) => !x)) return false;
  return { times: t, levels: l, start: typeof start === 'string' ? key(start) : start, sustain: times - 2, bipolar };
};
const GROUP_INFO = {
  'TVF ENV': { envelope: envelope('TVF', { levels: ['Level 1', 'Level 2', 'Level 3', 'Sustain Level'], end: 'End Level' }) },
  'TVA ENV': { envelope: envelope('TVA', { levels: ['Level 1', 'Level 2', 'Level 3', 'Sustain Level'], end: 'End Level' }) },
  'P-ENV': { envelope: envelope('P', { times: 4, start: 'Level 0', levels: ['Level 1', 'Level 2', 'Sustain Level'], end: 'End Level', bipolar: true }) },
};

// ------------------------------------------------------------------ the copy of the unit's memory (D-05: of one user bank)
// kept by the open device's own data object (g.objectData, ctx.data), so a device opened again starts without one
const copies = new WeakMap(); // -> { mem, at, bank, changed: Set(slot) }
export const copyOf = (g) => copies.get(g?.objectData) || null;
const copyIn = (ctx) => copies.get(ctx?.data) || null;
const slotOf = (mem, i) => mem.slice(i * PATCH_SIZE, (i + 1) * PATCH_SIZE);
const clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** cfg: {id, model, sysexNote, coverage, unitSetup, switches, panelStore, banks: 'panel' | 'select', steps} */
export function d50(cfg) {
  const { model } = cfg;
  const params = buildParams(cfg);
  const pOf = (blk, name) => {
    const p = params.find((x) => x.block === blk && x.name === name);
    if (!p) throw new Error(`${model} parameter ${blk} ${name} not found`);
    return p;
  };
  const known = new Set([...params.map((p) => p.at), ...Array.from({ length: 10 }, (_, i) => 0x80 + i), ...Array.from({ length: 10 }, (_, i) => 0x140 + i), ...Array.from({ length: 18 }, (_, i) => 0x180 + i)]);
  const limits = new Map(params.map((p) => [p.at, p.max]));
  /**
   * A patch as this unit can hold it: the bytes only another model uses cleared, values above a limit lowered. A switch
   * (1A8h-1AAh) above its limit is off: a D-50 has none of them and keeps whatever was sent there.
   */
  const clean = (d) => Uint8Array.from(d.subarray(0, PATCH_SIZE), (v, i) => {
    if (!known.has(i)) return 0;
    const top = limits.get(i) ?? 63;
    return v <= top ? v : SWITCHES.includes(i - 0x180) ? 0 : top;
  });
  const init = () => clean(vc1Defaults());
  const TR = vc1Translator({ params, pOf, defaults: init, nameOf, toneName, writeName, LISTS: { ...LISTS, pcm: LISTS.pcm.slice(0, 100) }, modelId: cfg.id, portamentoSwitch: cfg.switches });
  // D-550 / D-05 -> D-50: the exact bytes travel in the shared model, so that the report can name the switches it loses
  const toCommon = (d) => { const c = TR.patchToCommon(d); if (cfg.switches) c.extra.patch = toBase64(Uint8Array.from(d.subarray(0, PATCH_SIZE))); return c; };
  const fromCommon = (c, base) => {
    const raw = !cfg.switches && c.extra?.family === 'roland-d50' && c.extra.patch ? fromBase64(c.extra.patch) : null;
    if (raw?.length !== PATCH_SIZE) return TR.patchFromCommon(c, base);
    const lost = SWITCH_NAMES.filter((_, i) => raw[0x180 + SWITCHES[i]] === 1);
    return { data: clean(raw), report: { mapped: ['All other settings, exactly'], approximated: [], dropped: lost.length ? [`Not in a ${model} patch: ${lost.join(', ')}`] : [] } };
  };
  const temp = (ctx, d) => dt1s(channelOf(ctx), TEMP, clean(d));
  const dev = (api) => channelOf(api.ctx);
  const readTemp = async (api) => clean(await readBlock(api.g.client, MODEL, dev(api), at3(TEMP), PATCH_SIZE));

  // the D-550 takes the chase switch in key mode DUAL only, and clears it on a change to any mode but DUAL or WHOLE
  if (cfg.chaseInDual) {
    pOf('pt', 'Key Mode').after = (d) => { if (d[0x192] > 1) d[0x1a8] = 0; };
    pOf('pt', 'Key Mode').relayout = true;
    const chase = pOf('pt', 'Chase Switch');
    chase.dynamic = (d) => ({ readOnly: d?.[0x192] !== 1, help: 'Key mode DUAL only.' });
  }

  // -------------------------------------------------------- places: the unit's banks, and the copy of its memory
  const many = cfg.banks === 'select'; // D-05: 14 banks by bank select; the others: internal and card by program change
  const COPY = many ? 14 : 2;
  const thing = many ? 'user bank' : 'memory';
  const bankName = (b) => (many ? (b < 8 ? `U${b + 1}` : `P${b - 7}`) : 'IC'[b]);
  const pick = (b, i, ctx) => { const c = channelOf(ctx); return many ? [[0xb0 | c, 0, 87], [0xb0 | c, 32, b], [0xc0 | c, i]] : [[0xc0 | c, b * 64 + i]]; };
  const select = async (api, b, i) => { api.send(pick(b, i, api.ctx)); await sleep(150); };
  const copyMissing = () => new Error(`No copy of the ${thing} yet: press Read ${thing}.`);
  const theCopy = (c) => { if (!c) throw copyMissing(); return c; };
  const copyTitle = (c) => (many ? `Copy of ${bankName(c.bank)} (${clock(c.at)})` : `Copy of the memory (${clock(c.at)})`);
  const slots = {
    label: 'Patches',
    banks: (ctx) => {
      const c = copyIn(ctx);
      const own = many ? Array.from({ length: 14 }, (_, b) => [b, b < 8 ? `User ${b + 1}` : `Preset ${b - 7}`]) : [[0, 'Internal'], [1, 'Card']];
      return [...own, ...(c ? [[COPY, copyTitle(c)]] : [])];
    },
    count: 64,
    slotLabel: (b, i) => (b === COPY ? patchNo(i) : `${bankName(b)}-${patchNo(i)}`),
    name: nameOf,
    ...(many ? { names: (b) => (b >= 8 && b < COPY ? D05_PRESET_NAMES.slice((b - 8) * 64, (b - 7) * 64) : null) } : {}),
    recall: (b, i, ctx) => (b === COPY ? (copyIn(ctx) ? temp(ctx, slotOf(copyIn(ctx).mem, i)) : []) : pick(b, i, ctx)),
    fetch: async (api, b, i) => {
      if (b === COPY) return clean(slotOf(theCopy(copyOf(api.g)).mem, i));
      await select(api, b, i);
      return readTemp(api);
    },
    // the names only by selecting every patch; what was being edited is put back at the end
    scanBank: async (api, b, onName, shouldStop) => {
      if (b === COPY) { const { mem } = theCopy(copyOf(api.g)); for (let i = 0; i < 64; i++) onName(i, nameOf(slotOf(mem, i))); return; }
      const before = await readTemp(api);
      try {
        for (let i = 0; i < 64 && !shouldStop?.(); i++) {
          await select(api, b, i);
          onName(i, decodeText(await readBlock(api.g.client, MODEL, dev(api), at3(TEMP + 0x180), 18), 0, 18));
        }
      } finally { api.send(temp(api.ctx, before)); }
    },
    scannable: (b) => (many ? b < 8 || b === COPY : b !== 1),
    scanNote: (b) => (b === COPY ? '' : `Selects all 64 patches one after the other (about 15 seconds), then puts the edited patch back; the unit ends on ${bankName(b)}-88. Read ${thing} gets the names too.`),
    namesOnOpen: false,
    store: (b, i, ctx, data) => {
      if (b === COPY) { const c = theCopy(copyIn(ctx)); c.mem.set(clean(data), i * PATCH_SIZE); c.changed.add(i); return []; }
      return [...pick(b, i, ctx), ...temp(ctx, data), dt1(MODEL, channelOf(ctx), at3(STORE_ADDR), [0, 0])];
    },
    storeQuestion: (b, i) => (b === COPY ? `Put this patch into the copy as ${patchNo(i)}? The unit is not changed until Send ${thing}.` : `Select ${bankName(b)}-${patchNo(i)} on the ${model} and write this patch into it? This replaces what is there.`),
    writable: (b) => b === COPY || (b === 0 && !!cfg.panelStore),
    note: (b, ctx) => {
      const c = copyIn(ctx);
      if (b === COPY) return `${many ? bankName(c?.bank ?? 0) : 'The memory'} as read at ${clock(c?.at ?? 0)}${c?.changed.size ? `, ${c.changed.size} changed here` : ''}. Store changes the copy only; Send ${thing} writes all of it to the unit.`;
      const how = 'Play and Edit select the patch on the unit: edits not stored there are lost.';
      return b < (many ? 8 : 1) && !cfg.panelStore ? `${how} The ${model} takes no store command: press WRITE on it, or use Read ${thing}, store into the copy, and Send ${thing}.` : how;
    },
  };

  // -------------------------------------------------------- the whole memory (D-05: one user bank)
  const demoPanel = (api, what, oneWay = false) => () => { const tr = api.g.transport; tr.sim?.panel?.(what, oneWay)?.forEach((m) => tr._reply?.(m, 60)); };
  const redraw = (api) => { api.g.emit?.('refresh'); api.refresh?.(); };
  const bankField = (value) => ({ key: 'bank', label: 'User bank', type: 'select', value: String(value), options: Array.from({ length: 8 }, (_, b) => ({ value: String(b), label: `User ${b + 1}` })) });
  async function readAction(api) {
    const g = api.g;
    const how = (from) => `Reads ${from} (64 patches and reverb types 17-32) and saves it in the Branch Library. Press Read, then on the ${model}: ${cfg.steps.dump}`;
    let bank = 0;
    if (many) {
      const r = await api.form(`Read ${thing}`, [bankField(copyOf(g)?.bank ?? 0)], 'Read', `${how('one user bank')} The editor selects the bank first: edits not stored on the unit are lost.`);
      if (!r) return undefined;
      bank = Number(r.bank);
      await select(api, bank, 0);
    } else if (!(await api.confirm(`Read ${thing}`, how('the memory'), 'Read'))) return undefined;
    const mem = await readMemory(g, { model, start: g.host?.demo ? demoPanel(api, 'dump') : null });
    if (!mem) return undefined;
    copies.set(g.objectData, { mem, at: Date.now(), bank, changed: new Set(), reverbs: new Set() });
    for (let i = 0; i < 64; i++) for (const b of [bank, COPY]) g.setSlotName?.('patch', b, i, nameOf(slotOf(mem, i)));
    for (let i = 0; i < 16; i++) g.setSlotName?.('reverb', 0, i, typeName(typeOf(mem, i)));
    const title = many ? `${model} User ${bank + 1}` : `${model} memory`;
    await g.host?.library?.put?.({ device: cfg.id, name: title, bytes: memoryFile(channelOf(g.ctx), mem), kind: 'sysex', notes: `64 patches and reverb types 17-32, ${new Date().toLocaleString()}` });
    g.emit?.('library', title);
    redraw(api);
    return undefined;
  }
  async function sendAction(api) {
    const c = copyOf(api.g);
    if (!c) throw new Error(`Press Read ${thing} first: the whole ${thing} is replaced, so the editor sends only what it has read and you have changed.`);
    const lost = many ? 'What the selected bank holds is lost, and so are edits not stored on the unit.' : 'Anything stored on the unit since then is lost.';
    const loud = Array.from({ length: 16 }, (_, i) => i).filter((i) => growing(typeOf(c.mem, i))).map((i) => i + 17);
    const howls = loud.length ? `Reverb type ${loud.join(', ')} never dies away: its sound grows until it howls. ` : '';
    const r = await api.form(`Send ${thing}`, [...(many ? [bankField(c.bank)] : []), {
      key: 'way', label: 'Cables', type: 'select', value: 'both', options: [{ value: 'both', label: 'MIDI IN and OUT connected' }, { value: 'one', label: 'Only to the unit (one way)' }],
    }], 'Send', `${howls}Replaces all 64 patches and reverb types 17-32 ${many ? 'of a user bank ' : ''}on the ${model} with the copy ${many ? `of ${bankName(c.bank)} ` : ''}read at ${clock(c.at)} (changed: ${c.changed.size} patch${c.changed.size === 1 ? '' : 'es'}, ${c.reverbs.size} reverb type${c.reverbs.size === 1 ? '' : 's'}). ${lost} ${cfg.steps.protect}`);
    if (!r) return undefined;
    const oneWay = r.way === 'one';
    const bank = many ? Number(r.bank ?? c.bank) : 0;
    if (many) await select(api, bank, 0);
    const shows = many ? `The ${model} must show bank ${bankName(bank)} now: the load goes into the bank it shows. ` : '';
    if (!(await api.confirm('Start the load', shows + (oneWay ? `On the ${model}: ${cfg.steps.loadOneWay} When it waits for data, press Send now.` : `Press Send now, then on the ${model}: ${cfg.steps.load}`), 'Send now'))) return undefined;
    const ok = await sendMemory(api.g, c.mem, { model, oneWay, dev: channelOf(api.ctx), start: api.g.host?.demo ? demoPanel(api, 'load', oneWay) : null });
    if (!ok) return undefined;
    if (bank === c.bank) { c.changed.clear(); c.reverbs.clear(); }
    for (let i = 0; i < 64; i++) api.g.setSlotName?.('patch', bank, i, nameOf(slotOf(c.mem, i)));
    redraw(api);
    return undefined;
  }
  const initAction = { label: 'Init', title: 'Start from Roland\'s initial patch (not sent until you change something or press Send)', run: (api) => { api.setData(init()); } };

  // -------------------------------------------------------- SysEx in and out
  const own = (raw) => { const p = parse(raw); return p?.ok ? p : null; };
  const rename = (text) => text?.replace('D-50/VC-1', model) ?? null;
  const usesVc1 = (msgs) => msgs.some((m) => { const p = own(m); if (!p) return false; const a = addrToInt(p.addr); return p.data.some((v, i) => { const b = baseOf(a + i); if (b === null) return false; const k = a + i - b; return (v && k >= 0x1ab && k <= 0x1ad) || (v > 99 && [0x07, 0x47, 0xc7, 0x107].includes(k)); }); });
  const transfers = [
    { label: `Read ${thing}`, title: 'All 64 patches and reverb types 17-32: the dump is started on the unit', run: readAction },
    { label: `Send ${thing}`, title: `Replace all 64 patches and reverb types 17-32 ${many ? 'of a user bank' : 'on the unit'} with the copy`, disabled: (g) => (copyOf(g) ? null : `Read ${thing} first`), run: sendAction },
  ];
  const patchRequest = { label: 'Temporary patch', bytes: (ctx) => rq1Msg(channelOf(ctx), TEMP, PATCH_SIZE), expect: 2, quiet: 600, timeout: 2500 };

  const nameField = [vc1NameField('Name', 0x180, 18), vc1NameField('Upper tone', 0x80, 10), vc1NameField('Lower tone', 0x140, 10)]
    .map((f) => ({ ...f, send: (d, ctx, before) => f.send(d, { ...ctx, deviceId: channelOf(ctx) }, before), help: `Up to ${f.length} characters: letters, digits, - and space` }));

  const def = {
    coverage: cfg.coverage,
    unitSetup: cfg.unitSetup,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x00 },
    deviceId: false,
    ...(cfg.identity === undefined ? {} : { identity: cfg.identity }),
    minGap: 20,
    // a program change loads the patch and a store writes it: the unit needs a moment before the next message
    gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 100 : b[0] === 0xf0 && b[4] === CMD.DT1 && b[5] === 0 && b[6] === 0x20 ? 300 : b[0] === 0xf0 && b[4] === CMD.DT1 && b[5] >= 2 ? 60 : 0),
    speedTest: { target: { object: 'patch', label: 'Temporary patch' } },
    // a D-50 takes the others' patches through fromCommon, which names what it loses
    deviceIds: cfg.switches ? cfg.family.filter((x) => x !== cfg.id) : [],
    describe: (raw) => rename(describe(raw)),
    recognise: (raw) => !!own(raw),
    // a patch with the VC-1's own settings or its waves 101-128 is the V-Synth XT's
    prefer: (msgs) => (usesVc1(msgs) ? 0.5 : 1),
    isOwn: isD50,
    isRequest: (raw) => isD50(raw) && (raw[4] === CMD.RQ1 || raw[4] === CMD.RQD),
    libraryItems: (msgs) => libraryItems(msgs).map((x) => (x.key === 'other' ? { ...x, label: `Other ${model} messages` } : x)),
    requests: [patchRequest],
    objects: [{
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PATCH_SIZE, autoLoad: true, init, params, receive,
      fetch: readTemp,
      sections: [
        { key: 'patch', label: 'Patch' }, { key: 'upper', label: 'Upper tone' }, { key: 'u1', label: 'Upper partial 1' }, { key: 'u2', label: 'Upper partial 2' },
        { key: 'lower', label: 'Lower tone' }, { key: 'l1', label: 'Lower partial 1' }, { key: 'l2', label: 'Lower partial 2' },
      ],
      cols: 3, groupInfo: GROUP_INFO,
      name: nameOf, setName: (d, name) => { if (nameOf(d).trim() !== name.trim()) writeName(d, 0x180, 18, name); }, nameField,
      toCommon, fromCommon,
      note: `Edits the patch the ${model} is playing; changes are heard at once.`,
      actions: [
        ...transfers,
        initAction,
      ],
      sendAll: { label: `Send to the ${model}`, title: 'Send the whole patch to the unit to hear it (not stored)', build: (data, ctx) => temp(ctx, data) },
      generator: { exclude: ['MIDI'], shorter: 'time' },
      toSyx: (data, ctx) => temp(ctx, data).flat(),
      fromSyx: (msgs) => { const r = assemble(msgs); return r ? clean(r.data) : null; },
      slots,
    }, reverbObject({ model, thing, copyOf, copyIn, missing: copyMissing, channelOf, actions: transfers })],
    simulate: () => simulator(cfg, { init, limits, known, writeName }),
  };
  def._test = { params, pOf, init, clean, simulate: def.simulate, readAction, sendAction, TR };
  return def;
}

// ------------------------------------------------------------------ demo unit
const DEMO = ['Demo Fifths', 'Demo Soft Pad', 'Demo Solo Saw', 'Demo Marimba', 'Demo Split Bass', 'Demo Organ', 'Demo Chaser', 'Demo Glass'];
/** Patches of our own from Roland's initial patch, by a few values. */
function demoPatch(init, n) {
  const d = init();
  writeName(d, 0x180, 18, DEMO[n] || `Demo Patch ${patchNo(n)}`);
  writeName(d, 0x80, 10, `Upper ${patchNo(n)}`);
  writeName(d, 0x140, 10, `Lower ${patchNo(n)}`);
  const put = (at, ...v) => d.set(v, at);
  if (n === 0) { put(0x40, 43); put(0x06, 1); put(0x46, 1); put(0xab, 2); }
  if (n === 1) { put(0x27, 60, 40, 50, 60, 70); put(0x0d, 45); put(0xaa, 1); put(0xad, 60); }
  if (n === 2) { put(0x192, 4); put(0x06, 1); put(0x0d, 55); }
  if (n === 3) { put(0x8a, 5); put(0x07, 0); put(0x47, 7); }
  if (n === 4) { put(0x192, 2); put(0x193, 24); put(0x14a, 2); put(0xc7, 26); }
  if (n === 5) { put(0x8a, 2); put(0x07, 47); }
  if (n === 6) { put(0x192, 1); put(0x1a3, 70, 40); }
  if (n === 7) { put(0x8a, 1); put(0x40, 55); }
  return d;
}

function simulator(cfg, { init, limits, known }) {
  const banks = cfg.banks === 'select' ? 14 : 1;
  const mem = new Uint8Array(banks * MEMORY_SIZE);
  for (let b = 0; b < banks; b++) for (let i = 0; i < 64; i++) mem.set(demoPatch(init, i), b * MEMORY_SIZE + i * PATCH_SIZE);
  for (let b = 0; b < banks; b++) demoTypes().forEach((x, k) => putType(mem.subarray(b * MEMORY_SIZE, (b + 1) * MEMORY_SIZE), k, x));
  const st = { temp: mem.slice(0, PATCH_SIZE), mem, bank: 0, msb: 0, slot: 0, card: false, dump: null, load: false, refused: 0, protect: false };
  const base = () => st.bank * MEMORY_SIZE;
  const ok = (k, v) => (known.has(k) ? v <= (limits.get(k) ?? 63) : true);
  const reply = (dev, addr, data) => dt1s(dev, addr, data);
  const reach = (a) => (a >= MEMORY && a < MEMORY + MEMORY_SIZE ? a - MEMORY : -1);
  const bank = () => st.mem.slice(base(), base() + MEMORY_SIZE);
  return {
    st,
    /** The user at the unit: 'dump' or 'load' on its Data Transfer page. */
    panel: (what, oneWay = false) => {
      const size = intToAddr(MEMORY_SIZE, 3);
      if (st.bank >= 8) return []; // a D-05 with a preset bank selected
      if (what === 'dump') {
        if (oneWay) return dt1s(0, MEMORY, bank());
        st.dump = packets(0, CMD.DAT, bank());
        return [packet(0, CMD.WSD, MEMORY, size)];
      }
      st.load = true;
      return oneWay ? [] : [packet(0, CMD.RQD, MEMORY, size)];
    },
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xb0) { if (b[1] === 0) st.msb = b[2]; if (b[1] === 32 && st.msb === 87 && b[2] < banks) st.next = b[2]; return []; }
      if (kind === 0xc0) {
        if (cfg.banks === 'select') { st.bank = st.next ?? st.bank; st.slot = b[1] & 63; } else { if (b[1] > 63) return []; st.slot = b[1]; }
        st.temp = st.mem.slice(base() + st.slot * PATCH_SIZE, base() + (st.slot + 1) * PATCH_SIZE);
        return [];
      }
      if (!isD50(b)) return [];
      const dev = b[2];
      if (b[4] === CMD.ACK) { if (!st.dump) return []; const m = st.dump.shift(); if (m) return [m]; st.dump = null; return [short(dev, CMD.EOD)]; }
      if (b[4] === CMD.EOD) { if (!st.load) return []; st.load = false; return [short(dev, CMD.ACK)]; }
      if (b[4] === CMD.RQ1) {
        const a = addrToInt(Array.from(b.slice(5, 8))), n = addrToInt(Array.from(b.slice(8, 11)));
        if (a < TEMP + PATCH_SIZE) return reply(dev, a, st.temp.slice(a, Math.min(PATCH_SIZE, a + n)));
        return []; // no unit answers for its memory
      }
      const p = parse(b);
      if (!p?.ok) return [];
      const a = addrToInt(p.addr);
      if (a === STORE_ADDR) { if (cfg.panelStore) st.mem.set(st.temp, base() + st.slot * PATCH_SIZE); return []; }
      p.data.forEach((v, i) => {
        const x = a + i;
        if (x < TEMP + PATCH_SIZE) { if (ok(x, v)) st.temp[x] = v; else st.refused++; return; }
        const k = reach(x);
        if (k >= 0 && st.load && !st.protect) { if (x >= REVERB || ok(k % PATCH_SIZE, v)) st.mem[base() + k] = v; else st.refused++; }
      });
      if (cfg.chaseInDual && st.temp[0x192] > 1) st.temp[0x1a8] = 0;
      return b[4] === CMD.DAT ? [short(dev, CMD.ACK)] : [];
    },
  };
}
export { BLOCKS, CHARSET, MEMORY_SIZE };
