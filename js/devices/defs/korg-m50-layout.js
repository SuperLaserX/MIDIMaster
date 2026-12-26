// Korg M50 family: where a model's data, groups, banks and messages differ. The M50 and the KROME have the values here; the M3 gives its own
// (T.layout, T.banks in korg-m3-model.js). docs/devices/korg-m50.md, korg-m3.md.
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const M50 = {
  /** First groups of the settings tables: of a program, its Edit pages, a song; what an effect block's, Tone Adjust's and kit key's group is. */
  groups: { program: 55, programEdit: 79, song: 117, kit: 0x72, effects: { program: 0, combi: -0x18, song: 0x96 }, adjust: { program: 0x38, combi: 0x1c, song: 0xa0 } },
  /** Places: a program's Tone Adjust, the timbres and tracks of a combination and song; how many bytes a song's own part lies further than the M50's. */
  adjustAt: 0x360, partsAt: 0x344, songShift: 0, tempo: 'Arpeggiator|Tempo',
  /** Global settings: the names of the categories, the user scales (a tone's place in them), the bytes the unit keeps when it receives them, the
   *  external setups: controls as [name of number k, how many, first byte, kind: cc a controller, note a note or controller with a velocity]. */
  global: {
    names: { program: ['Program', 0x2556, 0x2706], combi: ['Combination', 0x3486, 0x3636] }, scale: (s, k) => 0x2416 + 12 * s + k, note: (n) => 0x24d6 + n, kept: [4, 7, 0x43b7],
    setups: { at: 8, size: 0x48, used: 0x2408, controls: [[(k) => `Knob ${(k & 3) + 1}-${k < 4 ? 'A' : 'B'}`, 8, 24, 'cc'], [(k) => `Chord SW ${k + 1}`, 4, 56, 'note']] },
  },
  /** The numbers of the messages' kinds, and of whole banks. `control` is the rest of a song: tempo, track names, patterns, RPPR; `events` its
   *  notes (the block's number stands for a bank); `cue` a cue list, which the unit takes and does not give. */
  types: { program: 0, combi: 1, song: 2, global: 3, kit: 4, control: 8, events: 9, drum: 0x0b, drumEvents: 0x0c, cue: 0x0d, pattern: 0x16 },
  bankTypes: { 0x0f: 'program', 0x11: 'combi', 0x12: 'kit', 0x17: 'pattern' },
  protect: { program: 1, combi: 2, song: 4, control: 4, kit: 8, pattern: 16 },
  modes: ['Combination', 'Combination Edit', 'Program', 'Program Edit', 'Sequencer', 'Media', 'Global', '7'],
};
/** The layout of model T. */
export const layoutOf = (T) => (T.wholeLayout ??= T.layout ? { ...M50, ...T.layout, groups: { ...M50.groups, ...T.layout.groups }, global: { ...M50.global, ...T.layout.global } } : M50);

export const BANKS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** The banks of programs or combinations: id (as a timbre has it), code (in a message), lsb (Bank Select), label. */
export const banksOf = (T, kind) => T.banks?.[kind] ?? ((T.bankLists ??= {})[kind] ??= list(kind === 'program' ? T.programBanks : T.combiBanks, (b) => ({ id: b, code: b, lsb: b, label: BANKS[b] })));
export const bankOf = (T, kind, id) => banksOf(T, kind).find((b) => b.id === id) ?? null;
const GM = 6, GD = 16; // the program banks as the OS numbers them: 0-4 A-E, 5 F (KROME), 6 GM, 7-15 g(1)-g(9), 16 g(d)
export const bankLabel = (T, kind, b) => bankOf(T, kind, b)?.label ?? (kind !== 'program' ? `Bank ${b} ` : b === GM ? 'GM' : b > GM && b < GD ? `g(${b - GM})` : b === GD ? 'g(d)' : b < GM ? BANKS[b] : `Bank ${b} `);
/** The drum kits as the messages have them: code, first kit, how many. 32 of bank 0, then 16 each; the GM kits after the unit's own. */
export const kitBlocks = (T) => (T.kitBlocks ??= [{ code: 0, from: 0, count: 32 }, ...list((T.kits - 32) / 16, (k) => ({ code: 0x40 + k, from: 32 + 16 * k, count: 16 }))]);
/** A drum kit's place in a message: [bank, number], and back. */
export const kitAddress = (T, n) => { if (n >= T.kits) return [0x3f, n - T.kits]; const b = kitBlocks(T).findLast((x) => n >= x.from); return [b.code, n - b.from]; };
export const kitNumber = (T, code, n) => { if (code === 0x3f) return T.kits + n; const b = kitBlocks(T).find((x) => x.code === code); return b ? b.from + n : null; };
