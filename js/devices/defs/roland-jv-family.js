// What the Roland JV rack units with SR-JV80 slots share (JV-1080 and relatives): names of waves, patches and rhythm sets by
// group, bank select, selecting a patch or performance and waiting until the unit reports it, finding the expansion boards.
// Panel mode, the current performance and the current patch are system bytes 00-05 on all of them.
//
//   const F = jvFamily({ name, model, R, slots, presets, patchBanks, perfBanks, rhythms, ... }); see roland-jv1080.js

import { readText } from '../../core/model/memmap.js';
import { dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';
import { INT_A_WAVES, INT_B_WAVES } from './roland-jv2080-waves.js';
import { BOARD_RHYTHM_SETS } from './roland-jv2080-rhythm.js';
import { boardLists, forgetBanks } from './roland-jv-boards.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num3 = (i) => String(i + 1).padStart(3, '0');
const LETTERS = 'ABCDEFGH';
const TITLES = { 1: 'Pop', 2: 'Orchestral', 3: 'Piano', 4: 'Vintage Synth', 5: 'World', 6: 'Dance', 7: 'Super Sound Set', 8: 'Keyboards of the 60s & 70s', 9: 'Session', 10: 'Bass & Drum', 11: 'Techno', 12: 'Hip Hop', 13: 'Vocal', 14: 'Asia', 15: 'Special FX', 16: 'Orchestral II', 17: 'Country', 18: 'Latin', 19: 'House', 97: 'Experience III', 98: 'Experience II', 99: 'Experience' };
export const boardName = (id) => `SR-JV80-${String(id).padStart(2, '0')}${TITLES[id] ? ` ${TITLES[id]}` : ''}`;
const numbered = (count, nameOf = () => '') => Array.from({ length: count }, (_, i) => { const n = nameOf(i); return [i, n ? `${num3(i)} ${n}` : num3(i)]; });
const boardSets = (id) => BOARD_RHYTHM_SETS[id] || [];

/**
 * name: 'JV-1080'; model: [0x6a]; R: dt1Blocks of the unit; slots: expansion slots; letter: 'EXP-' (slot names on the LCD)
 * intGroups: {group ID: label}; presets, rhythms: {label: names}; performances: {label: names}
 * patchBanks / perfBanks: [{label, msb, lsb, group (ID), user, card, preset, slot}]; patch(), patchBase, patchTarget: the patch object
 */
export function jvFamily(cfg) {
  const { name, model, R, slots, letter, intGroups, presets, performances, rhythms, patchBanks, perfBanks, patchBase, patchTarget } = cfg;
  const boardsOf = (ctx) => ctx?.settings?.jvBoards || null;
  const slotName = (k) => `${letter}${LETTERS[k]}`;

  // ------------------------------------------------------------ names
  const LIST = boardLists(SRJV80_BOARDS);
  const { patches: boardPatches, count: boardPatchCount } = LIST;
  /** Boards to choose from: the installed ones once found, else all; the current value is always offered. */
  function boardOptions(ctx, current, keep = () => true) {
    const installed = boardsOf(ctx);
    const list = [...new Set(installed ? installed.filter(Boolean) : Object.keys(TITLES).map(Number))].filter(keep).sort((a, b) => a - b);
    const out = list.map((id) => {
      const at = (installed || []).map((x, k) => (x === id ? LETTERS[k] : null)).filter(Boolean);
      return [id, `${boardName(id)}${at.length ? ` (slot ${at.join(', ')})` : ''}`];
    });
    if (current !== undefined && !list.includes(current)) {
      out.push([current, current ? `${boardName(current)}${installed && !installed.includes(current) ? ' (not installed)' : ''}` : '(none)']);
      out.sort((a, b) => a[0] - b[0]);
    }
    return out;
  }
  const pcm = () => Array.from({ length: 128 }, (_, i) => [i, `PCM card ${i}`]);
  // a preset tone that is switched off can hold an ID without waves
  const waveGroups = (type, ctx, current) => (type === 0 ? [[1, 'INT-A'], [2, 'INT-B'], ...(current === undefined || current === 1 || current === 2 ? [] : [[current, `ID ${current} (no waves)`]])] : type === 2 ? boardOptions(ctx, current) : pcm());
  function waves(type, id) {
    const names = type === 2 ? SRJV80_BOARDS[id]?.waves : type === 0 ? { 1: INT_A_WAVES, 2: INT_B_WAVES }[id] : null;
    return names ? numbered(names.length, (i) => names[i]) : numbered(256);
  }
  const intList = () => Object.entries(intGroups).map(([k, v]) => [Number(k), v]);
  const patchGroups = (type, ctx, current, rhythm) => (type === 0 ? intList() : type === 2 ? boardOptions(ctx, current, rhythm ? (id) => boardSets(id).length > 0 : undefined) : pcm());
  function patchName(type, id, n, ctx) {
    if (type === 2) return boardPatches(id, ctx)?.[n] ?? '';
    if (type) return '';
    return (id === 1 ? ctx?.names?.patch?.get(`0:${n}`) : presets[intGroups[id]]?.[n]) ?? '';
  }
  const patchNumbers = (type, id, ctx) => numbered(type === 0 ? 128 : (type === 2 && boardPatchCount(id, ctx)) || 256, (n) => patchName(type, id, n, ctx));
  function rhythmNames(type, id, ctx) {
    if (type === 2) return boardSets(id);
    if (type) return ['', ''];
    return id === 1 ? [0, 1].map((i) => ctx?.names?.rhythm?.get(`0:${i}`) ?? '') : rhythms[intGroups[id]] || ['', ''];
  }
  const rhythmNumbers = (type, id, ctx) => { const l = rhythmNames(type, id, ctx); return numbered(l.length, (i) => l[i]); };
  /** Performance numbers as system byte 01 holds them: USER, CARD, PR-A, PR-B, 32 each. */
  const performanceOptions = (ctx) => Array.from({ length: 128 }, (_, v) => {
    const bank = ['USER', 'CARD', 'PR-A', 'PR-B'][v >> 5];
    const n = bank === 'USER' ? ctx?.names?.performance?.get(`0:${v & 31}`) : performances[bank]?.[v & 31];
    return [v, `${bank} ${String((v & 31) + 1).padStart(2, '0')}${n ? ` ${n}` : ''}`];
  });
  const perfNumber = (b, i) => ({ USER: 0, CARD: 32, 'PR-A': 64, 'PR-B': 96 })[b.label] + i;

  // ------------------------------------------------------------ banks
  const second = (b) => (b.slot !== undefined && b.lsb & 1 ? 128 : 0);
  const bankBoard = (b, ctx) => (b.slot === undefined ? undefined : boardsOf(ctx)?.[b.slot]);
  function bankLabel(b, ctx) {
    const id = bankBoard(b, ctx);
    return id ? `${b.label} (${boardName(id)})` : id === 0 ? `${b.label} (empty)` : b.label;
  }
  function bankCount(b, ctx) {
    const id = bankBoard(b, ctx);
    const n = id ? boardPatchCount(id, ctx) : null;
    return n === null ? 128 : Math.max(0, Math.min(128, n - second(b)));
  }
  /** Names of a whole bank known without asking the unit, or null. */
  function bankNames(b, ctx) {
    if (b.preset) return presets[b.preset];
    const id = bankBoard(b, ctx);
    const part = (id ? boardPatches(id, ctx) : null)?.slice(second(b), second(b) + bankCount(b, ctx));
    return part && part.length === bankCount(b, ctx) && part.every((x) => typeof x === 'string') ? part : null;
  }
  function bankNote(b, ctx) {
    if (b.slot === undefined) return b.card ? ' Needs a data card in the unit.' : '';
    const id = bankBoard(b, ctx);
    return id ? (LIST.own(id, ctx) ? '' : ` The names are ${boardName(id)}'s.`) : id === 0 ? ' No board was found in this slot.' : ' Press Find boards to see which board is in this slot.';
  }

  // ------------------------------------------------------------ selecting
  const sysData = (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system : null);
  const patchChannel = (ctx) => sysData(ctx)?.[0x1d] ?? ctx.channel;
  const controlChannel = (ctx) => sysData(ctx)?.[0x1c] ?? ctx.channel;
  const select = (ch, b, i) => [[0xb0 | ch, 0, b.msb], [0xb0 | ch, 32, b.lsb], [0xc0 | ch, i]];
  const panelMode = (ctx, mode) => { const s = sysData(ctx); if (s) s[0] = mode; return dt1(model, ctx.deviceId, [0, 0, 0, 0], [mode]); };
  async function readHead(api) {
    const s = await readBlock(api.g.client, model, api.ctx.deviceId, [0, 0, 0, 0], 6);
    sysData(api.ctx)?.set(s, 0);
    return s;
  }
  /** Read system bytes 00-05 until `check` passes; null after `ms`. */
  async function waitFor(api, check, ms = 2500) {
    const t0 = Date.now();
    for (;;) {
      const s = await readHead(api);
      if (check(s)) return s;
      if (Date.now() - t0 > ms) return null;
      await sleep(api.g?.demo ? 10 : 100);
    }
  }
  async function ensureMode(api, mode) {
    if ((await readHead(api))[0] === mode) return;
    api.send(panelMode(api.ctx, mode));
    if (!(await waitFor(api, (s) => s[0] === mode, 3000))) throw new Error(`The ${name} did not switch to ${mode ? 'patch' : 'performance'} mode.`);
  }
  const number = (s) => (s[4] << 4) | s[5];
  const shows = (b, i) => (s) => (b.slot !== undefined ? s[2] === 2 && number(s) === i + second(b) : s[2] === 0 && s[3] === b.group && number(s) === i);
  async function selectPatch(api, b, i, ms) {
    await ensureMode(api, 1);
    api.send(select(patchChannel(api.ctx), b, i));
    return waitFor(api, shows(b, i), ms);
  }
  const needPatch = async (api, b, i) => {
    if (await selectPatch(api, b, i)) return;
    throw new Error(`The ${name} did not select ${b.label} ${num3(i)}.${b.slot !== undefined || b.card ? ' No board or card there?' : ' Check Rx program change, Rx bank select and the patch receive channel (System page).'}`);
  };
  async function selectPerformance(api, b, i) {
    const ch = controlChannel(api.ctx);
    if (ch > 15) throw new Error('The control channel is OFF (System page), so performances cannot be selected over MIDI.');
    await ensureMode(api, 0);
    api.send(select(ch, b, i));
    if (!(await waitFor(api, (s) => s[1] === perfNumber(b, i)))) throw new Error(`The ${name} did not select performance ${b.label} ${i + 1}.${b.card ? ' Is a data card inserted?' : ' Check Rx program change, Rx bank select and the control channel (System page).'}`);
  }
  async function restore(api, before) {
    const b = patchBanks.find((x) => (before[2] === 2 ? x.slot !== undefined && boardsOf(api.ctx)?.[x.slot] === before[3] && second(x) === (number(before) & 128) : before[2] === 0 && x.group === before[3]));
    if (b) await selectPatch(api, b, number(before) & 127);
    else { api.send(dt1(model, api.ctx.deviceId, [0, 0, 0, 2], Array.from(before.slice(2, 6)))); await sleep(300); }
    if (before[0] !== 1) await ensureMode(api, before[0]);
  }
  /** Run a job that selects patches, then put back the patch, the panel mode and the temporary patch with its edits. */
  async function keeping(api, job) {
    const built = cfg.patch();
    const before = await readHead(api);
    await ensureMode(api, 1);
    const keep = await R.fetchParts(api, built, patchBase);
    try { return await job(); } finally {
      await restore(api, before);
      api.send(R.writeParts(built, keep, api.ctx.deviceId, patchBase));
    }
  }
  /** Names of a board or card bank, by selecting each patch. */
  const scanBank = (api, b, onName, stop) => keeping(api, async () => {
    const names = [];
    let board = 0;
    let end = null;
    for (let i = 0; i < 128 && !stop?.(); i++) {
      const s = await selectPatch(api, b, i, api.g?.demo ? 50 : 1500);
      if (!s) { end = i; api.toast(i ? `${b.label} holds ${i} patches.` : `Nothing answers in ${b.label}: no board or card there.`, i ? 'info' : 'warn'); break; }
      if (b.slot !== undefined) board = s[3];
      names[i] = readText(await readBlock(api.g.client, model, api.ctx.deviceId, intToAddr(patchBase), 12), 0, 12);
      onName(i, names[i]);
    }
    if (b.slot !== undefined) LIST.keep(api, board || bankBoard(b, api.ctx), second(b), names, end);
  });
  /** A board's patch as Edit read it: its name shows whether the board holds the patches of its list. */
  function seen(api, b, i, name) {
    const id = b.slot === undefined ? 0 : sysData(api.ctx)?.[3] ?? bankBoard(b, api.ctx);
    if (id && LIST.seen(api, id, i + second(b), name)) api.toast(LIST.told([boardName(id)]), 'info', 8000);
  }
  const boardNote = (b, ctx) => { const id = bankBoard(b, ctx); return id ? LIST.note(id, ctx, boardName(id)) : ''; };
  /**
   * Which board sits in each slot cannot be asked for: patch 1 of each slot is selected, and the unit reports the board's
   * number. A few patches of a board new in its slot (with the button: of every board) are compared with the board's built-in list; differs: gets the boards that do not hold it.
   */
  const findBoards = (api, differs = []) => keeping(api, async () => {
    const boards = [];
    const moved = new Set(); // slots whose remembered names are another board's
    const none = api.g?.demo ? 50 : 1200;
    let atUser = false;
    for (let k = 0; k < slots; k++) {
      api.g.setBusy?.(1, `Looking for an expansion board in slot ${LETTERS[k]}`);
      if (!atUser) await needPatch(api, patchBanks[0], 0);
      const s = await selectPatch(api, patchBanks.find((x) => x.slot === k), 0, none);
      boards.push(s ? s[3] : 0);
      atUser = !s;
      if (!s || boards.indexOf(s[3]) < k || !LIST.due(api, k, s[3])) continue;
      api.g.setBusy?.(1, `Comparing ${boardName(s[3])} with the built-in list`);
      const nameAt = async (n, there) => ((await selectPatch(api, patchBanks.find((x) => x.slot === k && second(x) === (n & 128)), n & 127, there ? 2500 : none))
        ? readText(await readBlock(api.g.client, model, api.ctx.deviceId, intToAddr(patchBase), 12), 0, 12) : null);
      const found = await LIST.check(api, s[3], nameAt);
      if (found === 'differs') differs.push(`${slotName(k)} ${boardName(s[3])}`);
      if (found) moved.add(k);
    }
    LIST.checked(api, boards);
    const last = boardsOf(api.ctx);
    boards.forEach((id, k) => { if (last && last[k] !== id) moved.add(k); });
    forgetBanks(api.g, 'patch', patchBanks.flatMap((x, i) => (moved.has(x.slot) ? [i] : [])));
    api.g.host.device.update({ jvBoards: boards, jvBoardsFound: Date.now() });
    return boards;
  });
  async function detectBoards(api) {
    if (!api.quiet && !(await api.confirm('Find expansion boards', 'Selects a few patches of each expansion board, then puts back the current patch with its edits. The result is remembered.', 'Find boards'))) return;
    const old = boardsOf(api.ctx);
    const differs = [];
    let boards;
    try { boards = await findBoards(api, differs); } finally { if (!api.quiet) api.g.setBusy?.(0); }
    const list = boards.map((id, k) => (id ? `${slotName(k)}: ${boardName(id)}` : null)).filter(Boolean).join(', ');
    if (!api.quiet || !old || old.join() !== boards.join()) api.toast(list ? `Expansion boards: ${list}` : 'No expansion boards found.', 'good', 6000);
    if (differs.length) api.toast(LIST.told(differs), 'info', 10000);
    api.refresh();
  }

  return {
    boardsOf, boardSets, bankBoard, waveGroups, waves, patchGroups, patchNumbers, rhythmNames, rhythmNumbers, performanceOptions, perfNumber,
    bankLabel, bankCount, bankNames, bankNote, sysData, patchChannel, controlChannel, select, panelMode, ensureMode, waitFor, selectPatch, needPatch, selectPerformance, scanBank, seen, boardNote, LIST, findBoards, detectBoards,
    connect: {
      connectTasks: [{ label: 'Finding expansion boards', enabled: (ctx) => ctx.settings?.jvScanBoards !== false, run: detectBoards }],
      connectOptions: [{ key: 'jvScanBoards', label: 'Find expansion boards when connecting', default: true, help: 'Selects patch 1 of each expansion slot, then puts back the current patch and its edits. A board that is new in its slot is also compared with its built-in list, and reported when it holds other patches.' }],
    },
    showPatchMode: () => { patchTarget.key = 'patch'; patchTarget.base = patchBase; },
  };
}

/**
 * def.prefer for units that share a model ID (Head Library import): 2 when a message holds a whole first block in this unit's
 * own size, 0 when any message reaches outside this unit's blocks, 1 when the messages fit but prove nothing. On a tie the
 * device the user chose wins, then the order in registry.js: a new unit goes after the ones that already read the same ID.
 * place(address) -> {object, base}; built: {object: result of dt1Blocks().build}; own: the objects whose size no other unit has
 */
export const preferBySize = (model, place, built, own = ['system', 'patch', 'performance']) => (msgs) => {
  let proof = false;
  for (const m of msgs) {
    const p = parseDt1(m, model);
    if (!p?.ok) continue;
    const a = addrToInt(p.addr);
    const w = place(a);
    const parts = built[w?.object]?.parts;
    if (!parts) return 0;
    const at = a - w.base + parts[0].address;
    const part = parts.find((x) => at >= x.address && at + p.data.length <= x.address + x.size);
    if (!part) return 0;
    if (part === parts[0] && own.includes(w.object) && p.data.length === part.size) proof = true;
  }
  return proof ? 2 : 1;
};

/**
 * Tone delay modes by value: 0-6 as the JV-1080's display routine names them, 7 from the JV-2080 owner's manual (p. 190). The JV-2080's
 * list of screen texts leaves TAP-SYNC out: no list by value. docs/devices/roland-jv2080.md
 */
export const DELAY_MODES = ['NORMAL', 'HOLD', 'PLAYMATE', 'CLOCK-SYNC', 'TAP-SYNC', 'KEY-OFF-N', 'KEY-OFF-D', 'TEMPO-SYNC'];
