// Pages for a plug-in board in the editor of a unit that carries it: they show while the board's box on the Connect page is ticked
// (def.wrapModule, registry.js). Used by yamaha-plg-an.js, yamaha-plg-dx.js, yamaha-plg-vl.js and yamaha-plg-drums.js.
//
// board: { setting, label, help, coverage, isBoard(raw), items(msgs), gap(b, ctx) (ms after a message, or 0), objects }

export const YAMAHA = 0x43, XG_MODEL = 0x4c, PARTS = 16, OFF = 127, HOST_PART = 128;
export const NOT_CHECKED = 'Made from the board\'s manual, not checked with the board.';
export const wire = (b) => Math.ceil(b.length * 0.32); // ms on the cable: the client counts a pause from the start of a message
export const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const xg = (ctx, addr, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), XG_MODEL, ...addr, ...bytes, 0xf7];
export const partOptions = [...Array.from({ length: PARTS }, (_, p) => [p, `Part ${p + 1} (A${String(p + 1).padStart(2, '0')})`]), [OFF, 'off']];
const partAssign = (address) => (ctx, part) => xg(ctx, [0x70, address, 0], [part]);
export const needPart = (part) => { if (part >= PARTS) throw new Error('Select the part the board plays first (Part Assign).'); };
/** The bank the part of the board has on the unit's Parts page (i 1: the bank's LSB). */
export const bankOf = (ctx, part, i = 0) => ctx?.data?.parts?.[part * HOST_PART + 1 + i];
/** A voice for the board's part, here and on the Parts page. */
export function choose(ctx, part, voice) {
  ctx?.data?.parts?.set(voice, part * HOST_PART + 1);
  return voice.map((v, i) => xg(ctx, [8, part, 1 + i], [v]));
}

/** The PLG100-XG has an editor of its own under these units (js/devices/engines.js). No message tells whether it is fitted. */
export const PLG_ENGINES = { find: async () => null };

// ------------------------------------------------------------------ the unit that carries the board
/** What the board's pages need of the unit: options and help of Part Assign, its message (or null), the bank the part has (undefined: not known), the messages
 *  that select a voice of the board for the part, whether a message does so, the texts of the page. */
export const XG_HOST = (name) => ({
  parts: partOptions, assign: partAssign, bankOf, choose, chooses: (b, part) => b[3] === XG_MODEL && b[4] === 8 && b[6] === 3 && b[5] === part,
  where: `on the Parts page of the ${name}`, noPart: 'The board plays no part: select one at Part Assign. ',
});
/** The CS6x, CS6R and S80: the board's part is fixed by the mode and its place, and a plug-in voice or a plug-in part says which voice of the board plays. */
export function modularHost(F, name) {
  const PLACES = { 0: ['remote', '4c1000', 0, [0x4c, 0x10]], 15: ['performance', '316000', 0, [0x31, 0x60]], 14: ['performance', '316000', 1, [0x31, 0x61]] };
  const held = (ctx, part) => { const [key, base, i, address] = PLACES[part], data = ctx?.data?.[key]; return { data, at: F.blockAt(key, base, i).at, address }; };
  return {
    fixed: true, parts: [[0, 'Part 1: Voice mode'], [15, 'Part 16: Performance mode, board 1'], [14, 'Part 15: Performance mode, board 2']],
    partHelp: `The part the board plays. The ${name} fixes it: choose its mode here.`, assign: () => () => null,
    bankOf: (ctx, part, i = 0) => { const { data, at } = held(ctx, part); return data?.[at + i]; },
    choose: (ctx, part, voice) => { const { data, at, address } = held(ctx, part); data?.set(voice, at); return voice.map((v, i) => F.change(ctx, [...address, i], [v])); },
    chooses: (b, part) => b[3] === 0x64 && !!PLACES[part] && b[4] === PLACES[part][3][0] && b[5] === PLACES[part][3][1] && b[6] === 2,
    // another sound, whole or by its voice of the board
    loads: (b) => b[0] === 0xf0 && b[1] === YAMAHA && b[3] === 0x64 && ((b[2] & 0xf0) === 0 || ((b[2] & 0xf0) === 0x10 && b[6] < 3 && Object.values(PLACES).some(([, , , a]) => a[0] === b[4] && a[1] === b[5]))),
    where: 'on the pages Plug-in voice and Performance', noPart: '', setup: `Select a plug-in voice on the ${name} first. The board's DevNo (UTILITY) must be this editor's device number. `,
  };
}

/** The S90, the Motif ES line and the MOTIF-RACK (def: their definition, with its message format; boards: how many it holds): the voice of the board is that of the
 *  plug-in voice (part 1, Voice mode) or of the plug-in part (16, 15, 14 in the other modes). A unit takes only the address of the mode it is in, so both are sent. */
export function motifHost(def, name, boards, devNo) {
  const F = def.format, MODES = [['performance', 0x31], ['mixing', 0x37]].filter(([key]) => F.KIND[key]), pages = MODES.map(([key]) => def.objects.find((o) => o.key === key).page), slot = (part) => PARTS - 1 - part;
  const places = (part) => (part ? MODES.map(([key, high]) => [key, [high, 0x60 + slot(part), 0]]) : [[null, [0x4c, 0x10, 0]]]);
  const loaded = (ctx, part) => { const l = part ? MODES.filter(([key]) => ctx?.data?.[key]) : []; return l.length === 1 ? { data: ctx.data[l[0][0]], at: F.blockAt(l[0][0], l[0][1] === 0x31 ? '316000' : '376000', slot(part)).at } : null; };
  const selects = (b) => { const m = F.parseChange(b); return (m && [0, 15, 14, 13].slice(0, boards + 1).find((part) => places(part).some(([, [h, i]]) => h === m.addr[0] && i === m.addr[1] && m.addr[2] < 3))) ?? -1; };
  // the unit sends the board all settings of the part again after each of the three, half a second each (seen with the OS of the Motif ES Rack and a PLG150-AP): what comes sooner is lost
  def.engines = PLG_ENGINES;
  const gapAfter = def.gapAfter, busy = (b) => { const m = F.parseChange(b); return !!m && m.addr[2] === 2 && ((m.addr[0] === 0x37 && m.addr[1] >= 0x60) || (m.addr[0] === 0x4c && m.addr[1] === 0x10)); };
  def.gapAfter = (b, ctx) => Math.max(gapAfter?.(b, ctx) ?? 0, busy(b) ? wire(b) + 1600 : 0);
  return {
    fixed: true, parts: [[0, 'Part 1: Voice mode'], ...Array.from({ length: boards }, (_, i) => [15 - i, `Part ${16 - i}: other modes, board PLG${i + 1}`])],
    partHelp: `The part the board plays. The ${name} fixes it: choose its mode and the place of the board here.`, assign: () => () => null,
    bankOf: (ctx, part, i = 0) => { const x = loaded(ctx, part); return x?.data[x.at + i]; },
    choose: (ctx, part, voice) => { const x = loaded(ctx, part); x?.data.set(voice, x.at); return places(part).flatMap(([, [h, m]]) => voice.map((v, i) => F.change(ctx, [h, m, i], [v]))); },
    chooses: (b, part) => selects(b) === part && F.parseChange(b).addr[2] === 2,
    loads: (b) => !!F.parseBulk(b) || selects(b) >= 0,
    where: `on ${pages.length > 1 ? 'the pages' : 'the page'} ${pages.join(' and ')}`, noPart: '', setup: `In Voice mode, select a plug-in voice of the board on the ${name} first. The board's ${devNo} (UTILITY) must be this editor's device number or all. `,
  };
}

export function withBoard(def, board) {
  const { recognise, libraryItems, gapAfter, isOwn, wrapModule, prefer } = def, keys = new Set(board.objects.map((o) => o.key));
  return Object.assign(def, {
    coverage: `${def.coverage} ${board.coverage}`,
    connectOptions: [...(def.connectOptions ?? []), { key: board.setting, label: board.label, default: false, help: board.help }],
    recognise: (raw) => recognise(raw) || board.isBoard(raw),
    // a file with the board's messages only is a file of the instrument the board is made after
    prefer: (msgs) => (msgs.every((m) => !recognise(m)) ? 0.4 : prefer?.(msgs) ?? 1),
    isOwn: (raw) => isOwn(raw) || board.isBoard(raw),
    gapAfter: (b, ctx) => Math.max(gapAfter?.(b, ctx) ?? 0, board.gap(b, ctx)),
    libraryItems: (msgs) => { const own = msgs.filter(board.isBoard); return [...libraryItems(msgs.filter((m) => !own.includes(m))), ...(own.length ? board.items(own) : [])]; },
    objects: [...def.objects, ...board.objects],
    wrapModule: (module) => {
      const inner = wrapModule ? wrapModule(module) : module;
      return {
        ...inner,
        async create(host) {
          const inst = await inner.create(host), before = Object.getOwnPropertyDescriptor(inst, 'pages'), all = () => (before?.get ? before.get.call(inst) : before?.value ?? []);
          const on = () => !!host.device.value[board.setting];
          let was = on();
          const off = host.settings.on('device', () => { if (on() !== was) { was = on(); host.shell?.renderNav?.(); } });
          Object.defineProperty(inst, 'pages', { get: () => (on() ? all() : all().filter((x) => !keys.has(x.key))), enumerable: true, configurable: true });
          const destroy = inst.destroy;
          inst.destroy = () => { off?.(); destroy(); };
          return inst;
        },
      };
    },
  });
}
