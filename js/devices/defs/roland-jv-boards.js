// Patch names and counts of SR-JV80 expansion boards, for every unit that takes them (roland-jv-gen2.js, roland-jv-family.js,
// roland-xv.js). The built-in lists come from one ROM of each board, but boards with the same number exist with other
// patches: a House, a Techno and a Special FX board in a JV-2080 held 256 each, not 156, 255 and 204. Those three are built in
// too (roland-srjv80-other.js) and found by comparing. Names read from the unit win over the built-in list, and a board that
// fits neither list shows no built-in name any more.
//
// Kept in the device settings, by SysEx device ID as the other names are (generic/namecache.js):
//   jvBoardOwn: {[device ID]: {[board]: {names: [name | null], count: n | null} | null}}   an entry: the board differs
//   jvBoardsChecked: {[device ID]: [board by slot]}   compared with their lists already (a JV-2080 takes 7 s for each)
//   jvBoardNames, jvBoardCounts: {[board]: ...}   boards without a built-in list (SR-JV80-97)
// The waves of the three boards above have the numbers of the built-in lists, so wave names stay as they are.

import { saveSlotNames } from '../generic/namecache.js';
import { SRJV80_OTHER } from './roland-srjv80-other.js';

const MAX = 256; // two banks of 128
const same = (a, b) => String(a ?? '').trimEnd() === String(b ?? '').trimEnd();

/** roms: {[board]: {patches, patchSource}}; builtIn: boards that are part of the unit (their list is its firmware's). */
export function boardLists(roms, builtIn = []) {
  const rom = (id) => roms[id]?.patches || null;
  /** What was read of a board that differs from its built-in list, or null. */
  const own = (id, ctx) => (rom(id) ? ctx?.settings?.jvBoardOwn?.[ctx.deviceId]?.[id] || null : null);
  /** Names in patch order (null: not read yet), or null when none are known. */
  function patches(id, ctx) {
    const o = own(id, ctx);
    const read = o ? o.names : rom(id) || ctx?.settings?.jvBoardNames?.[id];
    return read?.length ? read : null;
  }
  const whole = (o) => o.names.length >= (o.count ?? MAX) && o.names.every((n) => typeof n === 'string');
  /** How many patches the board has, or null when that is not known. */
  function count(id, ctx) {
    const o = own(id, ctx);
    if (o) return o.count ?? (whole(o) ? MAX : null);
    return rom(id)?.length ?? ctx?.settings?.jvBoardCounts?.[id] ?? null;
  }
  const save = (api, id, entry) => {
    const all = api.ctx.settings?.jvBoardOwn || {};
    const dev = api.ctx.deviceId;
    api.g.host.device.update({ jvBoardOwn: { ...all, [dev]: { ...all[dev], [id]: entry } } });
  };

  /**
   * Keep names read by selecting patches from `from` on; end: the first of them (0-127) the unit did not select, or null.
   * True when the board is found to differ from its built-in list by this.
   */
  function keep(api, id, from, names, end = null) {
    if (!id || (!names.length && !(end === 0 && from))) return false;
    const { settings } = api.ctx;
    if (!rom(id)) {
      const all = [...(settings?.jvBoardNames?.[id] || [])];
      names.forEach((n, i) => { all[from + i] = n; });
      const stop = end === null ? null : from + end;
      api.g.host.device.update({
        jvBoardNames: { ...settings?.jvBoardNames, [id]: Array.from(all, (x) => x ?? null) },
        ...(stop ? { jvBoardCounts: { ...settings?.jvBoardCounts, [id]: stop } } : {}),
      });
      return false;
    }
    if (builtIn.includes(id)) return false;
    const o = own(id, api.ctx);
    if (!o && names.every((n, i) => same(n, rom(id)[from + i])) && (end === null || from + end === rom(id).length)) return false;
    const all = [...(o?.names || [])];
    names.forEach((n, i) => { all[from + i] = n; });
    let n = o?.count ?? null;
    if (end !== null) { n = from + end; all.length = Math.min(all.length, n); } else if (n !== null && n < all.length) n = null;
    save(api, id, { names: Array.from(all, (x) => x ?? null), count: n });
    return !o;
  }
  /** Patch n of a board was selected and had this name: true when that shows that the board differs. */
  function seen(api, id, n, name) {
    const o = own(id, api.ctx);
    if (!rom(id) || builtIn.includes(id) || same(name, (o ? o.names : rom(id))[n])) return false;
    const names = [];
    names[0] = name;
    return keep(api, id, n, names);
  }

  /**
   * Does the installed board hold the patches of its list? nameAt(n, expected) selects patch n and gives its name, null
   * when the board has none there. Compared: the last patch, one in the middle, and that none follows the last.
   * 'differs' when that is new, 'back' when a board that differed fits the built-in list again, else null.
   */
  async function check(api, id, nameAt) {
    if (!rom(id) || builtIn.includes(id)) return null;
    const fits = async (list) => {
      for (const n of [list.length - 1, list.length >> 1]) if (!same(await nameAt(n, true) ?? '\0', list[n])) return false;
      return list.length >= MAX || await nameAt(list.length, false) === null;
    };
    const o = own(id, api.ctx);
    if (o && whole(o) && o.names.length && await fits(o.names)) return null;
    if (await fits(rom(id))) { if (o) save(api, id, null); return o ? 'back' : null; }
    const other = SRJV80_OTHER[id];
    if (other && await fits(other)) { save(api, id, { names: [...other], count: other.length }); return null; } // its names are known
    if (o && !whole(o)) return null; // still to be read
    save(api, id, { names: [], count: null, ...(other ? { compared: true } : {}) });
    return 'differs';
  }

  /** Compare the board in slot k now? When connecting only a board that is new in its slot; with Find boards always. */
  const due = (api, k, id) => {
    if (!api.quiet || api.ctx.settings?.jvBoardsChecked?.[api.ctx.deviceId]?.[k] !== id) return true;
    const o = own(id, api.ctx);
    return !!(o && !o.names.length && !o.compared && SRJV80_OTHER[id]); // marked as different before its other list was built in
  };
  const checked = (api, boards) => api.g.host.device.update({ jvBoardsChecked: { ...api.ctx.settings?.jvBoardsChecked, [api.ctx.deviceId]: [...boards] } });

  /** For the memory list, while names are missing: one line, the rest behind "More" (dom.js shortNote). */
  function note(id, ctx, name) {
    const o = own(id, ctx);
    if (!o || whole(o)) return '';
    return `This ${name} holds other patches than the built-in list: press Read names. Boards with the same number were made with different patches. Read names selects each patch once (a few minutes a bank) and remembers its name; until then the lists show numbers only. Play, Edit and the patch numbers are right either way. `;
  }
  /** Where the names shown come from. */
  const source = (id, ctx) => (own(id, ctx) || (!rom(id) && count(id, ctx) !== null) ? 'read' : roms[id]?.patchSource ?? null);
  const told = (names) => `${names.join(', ')}: other patches than the built-in list. Press Read names on the Patch page.`;

  return { own, patches, count, keep, seen, check, due, checked, note, source, told };
}

/** Forget the remembered names of banks whose board has changed ({[object key]: Map} of generic/module.js). */
export function forgetBanks(g, key, banks) {
  const m = g?.slotNames?.[key];
  let gone = 0;
  for (const k of [...(m?.keys() || [])]) if (banks.includes(Number(k.split(':')[0]))) { m.delete(k); g.unconfirmed?.[key]?.delete(k); gone++; }
  if (gone && !g.demo && g.entry) saveSlotNames(g.entry.id, g.deviceId, g.slotNames);
}
