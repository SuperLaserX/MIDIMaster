// Korg microX / X50 Editor native files, read and written byte for byte as Korg's editor (v1.0.5) does.
//
// Every file: id (4), BE size = file length - 8 (patched after the body), BE version 1, 0 (4), model id "KX25"
// (microX) / "KX50" (X50), 0 (12), the body, then 4 zero bytes. The reader takes any size field at or above the
// type's minimum. Item images are the unpacked SysEx images: program 444, combi 544, multi 1220, global 850, drum kit
// 4112 (16-byte name, 128 keys x 32 bytes from +0x10), arpeggio pattern 320, external control set 40; names are 16
// ASCII characters padded with spaces. State bytes (8): bank, number, 6 zeros. Mode byte: 0 COMBI PLAY, 1 COMBI EDIT,
// 2 PROG PLAY, 3 PROG EDIT, 4 MULTI, 6 GLOBAL. Knob block (0x80): 16 tracks x 8 knobs, bit 7 = value stored.
//   .Xall   combis A000..C127, multis, programs A000..E127 (the X50 leaves bank E unused), drum kits 00..39, arp
//           patterns U000..U250, ext sets 00..63, current combi / multi / program, combi / multi / program state,
//           global, 2 zeros, mode, 3 zeros, knob block (0xDBAD0). A size field of 0xDBA68..0xDBAEB is the old format:
//           no knob block, no trailing zeros, read as microX version 0.
//   trx     Total Recall / VST bank chunk: a 12-byte selection [combi bank (signed, -1 = A..C), combis per bank, multi
//           bank (-1), multis, program bank (signed, -1 = A..E), programs per bank, drum kits, arp patterns, ext sets,
//           global flag, 0, 0], the first n items of each selected bank, current combi / multi / program, the 3 states,
//           global + 2 zeros when flagged, mode, 3 zeros, knob block.
//   .Xallprog / .Xallcombi / .Xallmulti / .Xalldkit / .Xallapat / .Xallextc: every item of one kind.
//   .Xbankprog / .Xbankcombi: one bank of 128 (no bank stored: Korg saves the bank in the state and loads into the
//           bank selected in the editor).
//   .X1prog / .X1combi / .X1multi: the current (edit buffer) item + its 8 state bytes.
//   .X1dkit / .X1apat / .X1extc: one item (no number stored: Korg loads into the selected one).
// VST chunks wrap a native file: "CcnK", ..., "FBCh" (data at +0xA0, a trx file) or "FPCh" (data at +0x3C, a .X1prog /
// .X1combi / .X1multi file), fxID "KX25" / "KX50" at +16.
// Cross-model load (an X50 file into the microX editor or the reverse): program multisample numbers (BE 14 bits at
// 0x86 and 0x8A, plus 0x120 and 0x124 for Double programs; Drums programs untouched) and drum kit sample numbers
// (BE 16 bits at key+2..3 and key+0x0E..0x0F) go through Korg's u16 maps; a number past the end of a map becomes 0.
// Korg's own load gets this partly wrong (see KORG_BUGS below); `korgBugs: true` reproduces it exactly.
// Sources: static read of "microX Plug-In Editor.dll" v1.0.5 (writer FUN_1007d310, header FUN_1007d190 / size patch
// FUN_1007d0d0, reader FUN_1007d9b0 / FUN_1007ddf0, loader FUN_1007eb00, model maps FUN_1007ce50 / FUN_1007ced0);
// notes in re/korg/microx/work/dll/file_formats.md. The maps below are generated from the DLL by
// re/korg/microx/tools/gen_microx_pcg_tables.py. tests/korg-microx-files.test.js.
//
// KORG_BUGS (what korgBugs: true reproduces):
//   - drum kits: Korg remaps key+1..2 and key+0x0D..0x0E, one byte early, instead of the sample numbers;
//   - trx files: program banks are remapped with the drum kit map;
//   - .Xallprog / .Xbankprog: programs are not remapped at all.

export const OBJECTS = ['program', 'combination', 'multi', 'global', 'drumkit', 'arppattern', 'extcontrol'];
export const ITEM_SIZES = { program: 444, combination: 544, multi: 1220, global: 850, drumkit: 4112, arppattern: 320, extcontrol: 40 };
/** Items of each kind in the editor (and in the files): programs A..E always 5 banks, even on the X50. */
export const ITEM_COUNTS = { program: 640, combination: 384, multi: 128, drumkit: 40, arppattern: 251, extcontrol: 64 };
const BANKED = { program: true, combination: true };
export const MODEL_IDS = { microX: 'KX25', X50: 'KX50' };
/** Programs each model really has (the X50 has banks A..D). */
export const MODEL_PROGRAMS = { microX: 640, X50: 512 };

const HEADER = 32;
const XALL_BODY = 0xdbad0;
const XALL_OLD_MIN = 0xdba68;
const STATE = 8;
const KNOBS = 0x80;
const OBJ_OF_STATE = ['combination', 'multi', 'program']; // file order of current items and states

const T = (code, id, ext, korgLabel, label, object, count, minSize) =>
  ({ key: ext ? ext.slice(1) : 'trx', code, id, ext, korgLabel, label, object, count, single: count === 1, minSize });

/** One entry per native file type, keyed by the extension without its dot ('trx' for the Total Recall chunk). */
export const FILE_TYPES = {
  Xall: T(1, 'tra ', '.Xall', 'All Data', 'microX all data', null, null, 0xdbaec),
  trx: T(2, 'trx ', '', 'Total Recall / VST bank chunk', 'microX partial data', null, null, 0x1c),
  Xallprog: T(3, 'trpa', '.Xallprog', 'All Prog', 'microX programs', 'program', 640, 0x4561c),
  Xallcombi: T(4, 'trca', '.Xallcombi', 'All Combi', 'microX combinations', 'combination', 384, 0x3301c),
  Xallmulti: T(5, 'trma', '.Xallmulti', 'All Multi', 'microX multis', 'multi', 128, 0x2621c),
  Xbankprog: T(6, 'trpb', '.Xbankprog', 'Bank Program', 'microX program bank', 'program', 128, 0xde1c),
  Xbankcombi: T(7, 'trcb', '.Xbankcombi', 'Bank Combi', 'microX combination bank', 'combination', 128, 0x1101c),
  X1prog: T(8, 'trp ', '.X1prog', 'Program', 'microX program', 'program', 1, 0x1e0),
  X1combi: T(9, 'trc ', '.X1combi', 'Combi', 'microX combination', 'combination', 1, 0x244),
  X1multi: T(10, 'trm ', '.X1multi', 'Multi', 'microX multi', 'multi', 1, 0x4e8),
  Xalldkit: T(11, 'trda', '.Xalldkit', 'All DrumKit', 'microX drum kits', 'drumkit', 40, 0x2829c),
  Xallapat: T(12, 'trra', '.Xallapat', 'All Arpeggio Pattern', 'microX arpeggio patterns', 'arppattern', 251, 0x139dc),
  Xallextc: T(13, 'trea', '.Xallextc', 'All Ext.Control', 'microX external control sets', 'extcontrol', 64, 0xa1c),
  X1dkit: T(14, 'trd ', '.X1dkit', 'DrumKit', 'microX drum kit', 'drumkit', 1, 0x102c),
  X1apat: T(15, 'trr ', '.X1apat', 'Arpeggio Pattern', 'microX arpeggio pattern', 'arppattern', 1, 0x15c),
  X1extc: T(16, 'tre ', '.X1extc', 'Ext.Control', 'microX external control set', 'extcontrol', 1, 0x44),
};

/** The FILE_TYPES entry for a key ('X1prog'), extension ('.X1prog', any case), file id ('trp ') or code (8). */
export function findFileType(t) {
  if (t && typeof t === 'object' && t.key) return FILE_TYPES[t.key] || null;
  if (typeof t === 'number') return Object.values(FILE_TYPES).find((x) => x.code === t) || null;
  if (typeof t !== 'string') return null;
  if (FILE_TYPES[t]) return FILE_TYPES[t];
  const low = t.toLowerCase().replace(/^\./, '');
  return Object.values(FILE_TYPES).find((x) => x.key.toLowerCase() === low || x.id === t) || null;
}

const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const putBe32 = (b, o, v) => { b[o] = (v >>> 24) & 255; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; };
const s8 = (v) => (v > 127 ? v - 256 : v);

/** The 16-character name at the start of an item, trailing spaces and NULs removed. */
export function itemName(data) {
  if (!data || data.length < 16) return '';
  return ascii(data, 0, 16).replace(/[\s\0]+$/, '');
}

/** What Korg's editor builds before filling an item: zeros with a 16-space name (the global has no name). */
export function blankItem(object) {
  const d = new Uint8Array(ITEM_SIZES[object]);
  if (object !== 'global') d.fill(0x20, 0, 16);
  return d;
}

// ---------------------------------------------------------------- model conversion

// GENERATED BEGIN cross-model maps (re/korg/microx/tools/gen_microx_pcg_tables.py; do not edit by hand)
// u16 LE maps indexed by the old number (Korg: a number past the end becomes 0).
const PROGRAM_X50_TO_MICROX = 'AAAAAAAAAAAAAAEAAgADAAUAAwADAAMABAAFAAYABwAIAAkACgALAAwADQAOAA8AEAARABIAEwAUABUAFgAXABgAGQAaABsAHAAdAB4AHwAgACEAIgAjACQAJQAmACcAKAApACoAKwAsAC0ALgAvADAAMQAyADMANAA1ADYANwA4ADkAOgA7ADwAPQA+AD8AQABBAEIAQQBDAEQARQBGAEcASABJAEoASwBMAEwATQBOAE8AUABRAFIAUwBUAFUAVABWAFcAWQBaAFsAXABdAF4AXwBgAGEAYgBjAGQAZABlAGYAbQBnAGgAaQBqAGsAbABtAG4AbwBwAHEAcgBzAHQAdQByAHgAdgB3AHgAeQB6AHsAfAB9AH4AfwCAAIEAggCBAIIAgwCDAIQAhACFAIYAhgCGAIcAiACIAIgAiQCKAIsAjACNAI4AjwCQAJEAkgCTAJQAlQCWAJcAmACZAJoAmwCcAJ0AngCfAKAAoQCiAKMApAClAKYApwCoAKkAqgCrAKwArQCuAK8AsACxALIAswC0ALUAtgC3ALgAuQC/AMAAwQDCAMMAxADFAMYAxwDIAPsA/AD9AP4A/wAAAQEBAgEIAQUBBgH1APkA+gAhASIBIwEkAS0BLgEVARYBFwEYATMBNAE3ATgBSQFKAUcBSAFAAUEBRAFFAU8BUAFgAWEBYgFjAWQBZQFmAWcBbQFuAW8BcAF9AX4BdQFRAXYBWgGBAYIBgwF3AXgBeQF6AX8BgAFyAXMBdAGEAYUBhgGHAYgBiQGKAYsBjAGNAY4BjwGQAZEBkgGTAZQBlQGWAZcBmAGZAZoBmwGcAZ0BngGfAaABoQGiAaMBpAGlAaYBpwGoAakBqgGrAawBrQGuAa8BsAGxAbIBvgG/AcABwQHCAcMBxAHFAcYBxwHIAckBygHLAcwBzQHOAc8B2wHcAd0B3gHfAeAB4QHiAeMB5AHlAeYB5wHoAekB6gH1AfYB9wH4AfkB+gH7AfwB/QH+Af8BAAIBAgICAwIEAgUCBgIHAggCCQIKAgsCDAINAg4CDwIQAhECEgITAhQCFQIWAhcCGAIZAhoCGwIcAh0CHgIfAiACIQIiAiMCWgInAikCbAJaAjMCOAI0AjcCMgIZAhkCWwI5AjoCOwI8AkACQgJEAkYCQwJFAk4CTwJcAlkCUAJRAlICUwI9AkgCVAJeAngCdwJ2An0CcwJ0AnkCegJ7AnwCfgJ/AnACcQJsAm8CYAJhAnUCgAKBAg=='; // 0x101bc9c0, 470 entries
const PROGRAM_MICROX_TO_X50 = 'BAAFAAYACwAMAA0ADgAPABAAEQASABMAFAAVABYAFwAYABkAGgAbABwAHQAeAB8AIAAhACIAIwAkACUAJgAnACgAKQAqACsALAAtAC4ALwAwADEAMgAzADQANQA2ADcAOAA5ADoAOwA8AD0APgA/AEAAQQBCAEMARABFAEYARwBIAEkASgBMAE0ATgBPAFAAUQBSAFMAVABVAFcAWABZAFoAWwBcAF0AXgBfAGEAYgBvAGMAZABlAGYAZwBoAGkAagBrAGwAbQBuAHAAcQBzAHQAdQB2AHcAeAB5AHoAewB8AH0AfgB/AIAAgQCEAIUAhgCHAIgAiQCKAIsAjACNAI4AjwCQAJMAlQCXAJoAmwCcAJ8AoAChAKIAowCkAKUApgCnAKgAqQCqAKsArACtAK4ArwCwALEAsgCzALQAtQC2ALcAuAC5ALoAuwC8AL0AvgC/AMAAwQDCAMMAxADFAMYAxwDIAMkAygDLAMwAzQDOAM8A0ADOANAA0ADLANAA0QDSANMA1ADVANYA1wDYANkA4ABDAdsA9QDeAC4B8gDaAOAA2gDaANoA2gDaANoA3QDmAN0A9ADeAOQA7ADiACABRQE7AeAA3QDkAN0ARQEzAd4A3gDdAC0BnwDeAOcA5ABDAUoBSwFJAeUAQwFIAUsB5gDnANoA2wDcAN0A3gDfAOAA4QDgAEgB4wDkAOIA4gDeANoA3gAyAS0BRQE0ATsBRQEuAd8A3gDuAO8A8ADxAO4A7wDuAO8A6gDrAOgA6QDoAOkA6gDrAOgA6QDqAOsA6gDrAOwA7QDsAO0A7ADtAPIA8wDyAPMA9AD0APQA9QD4APkA9gD3APoA+gD7APoA+wD6APsA/AD9APgA+AD5APYA9wAJAfYA+wAAAf4A/wAPAQYBBgEGAQABDwEPAQ8BDwERAREBEQERARcBBAEAAQEBAgEDAQQBBQEGAQcBBgEHARcBCQEKAQgBCQEKAQsBHQEbARwBHQEOARABFQEWARcBGAEMAQwBDAENARkBGgESARMBFAEeAR8BIAEhASIBIwEkASUBJgEnASgBKQEqASsBLAEtAS4BLwEwATEBMgEzATQBNQE2ATcBOAE5AToBOwE8AT0BPgE/AUABQQFCAUMBRAFFAUYBRwFIAUkBSgFLAUwBUwFTAVoBTwFTAVUBUwFPAU4BTgFNAU0BTgFPAVABUQFSAVMBVAFVAVYBVwFYAVkBWgFbAVwBXQFeAVgBDwFaAVUBWgFYAQABUwFQARkBhwFfAWABYQFiAWMBZAFlAWYBZwFoAWkBagFrAWwBbQFuAWMBlAGaAZwBnQGSAYcBrwHAARwBbwFwAXEBcgFzAXQBdQF2AXcBeAF5AXoBewF8AX0BfgF/AYABgQGCAYMBhAGFAYYBhwGIAYkBigGLAYwBjQGOAY8BkAGRAZIBkwGUAZUBlgGXAZgBmQGaAZsBnAGdAZ4BvQHAAZ8BvQGsAYMBzwGsAawBUwHRAawBrAGnAWMBYwGDAY0BpgGuAasBrAGtAa4BvQHRAdEBrwGsAbABtQGxAbMBsgG/Ab4BEwETAb8BwAEcAbUBtgG5AboBuwG8Ab8BvwG1AZIBnAG4AaIBqgG3AaUBwAHAAdEB0gHSAdIB0QHRAdEB0QHRAdEB0gHSAc8BMgHOAdABzQHOAdIBxQHGAdMBwwHCAcEBxwHIAckBygHEAcsBzAHUAdUB'; // 0x101bcd70, 642 entries
const DRUM_X50_TO_MICROX = 'AAABAAIAAwAEAAUABwAJAAYABwAIAAkACgALAAwADQAOAA8AEAARAEAAPwBBADsARABGAEIAQwBIACsAMwA5ADIAOgA2AE8AUwBUAFUAXQBeAF8AYgBjAGUAZgBnAGgAaQBrAGwAbgBwAIcAiACJAIoAiwCMAI0AjgCUAJQAlACUAI4AjwDNAcwBkACRAJIAkwCUAJUAlgCXAJgAmQCaAJsAnACdAJ4AnwCgAKEAogCjAKQApQCmAKcApwCoANQAyQDLAMoA6QDLAMwAzgDQANIA2gDPANEACgHPANMA1wDZAMUAmALjAMMAxADIAN4A3ADYAN0A1gDfAO8A8AD0APUA9gD3APgA+QD6APsA/AD9AP4A/wAAAQEBtwACAQUBBgEHARgBGQEaARsBHAEdAR4BHwEgARgBGQEaASEBIgEjASQBJQEmAScBKAEpASoBKwEsATsBPAE9AT4BPwFAAUEBQgFDAUQBRQFGAUcBSAFCAUMBRAFGAUIBQwFCAUMBRwFGAW4BcgF0AU0BTgFKAUoBSwFMAVEBVQFWAVcBfgF/AWYBWwFcAV0BXgFzAW8BYQFiAWcBbAFrAWABdQF5AY0BjgGdAZABkQGiAawBrQGuAa8BsAGwAbEBsgGzAbQBtQG1AbkBugG7AcEBxgHHAcsBzAHNAc4BzwHQAdEBFAAVABIAIgAjACQAJgAnAK4ArwCrAK0ABAEPAZECLQFTAVQBSQFKAb4BpgKwAtUCwwI0ATUB7ADWArMCaAGTAbwCvQJSA8ACEAEUAZoDnAOdA9cC2ALZAtoC2wLcAt0C3gLfAuAC4QLiAuMC5ALlAuYC5wLoAvQC9QL2AvcC+ALSAdUB0wGXApwCkgLWAdcB2AHZAdoB2wHcAd0B3gHfAeAB4QHiAeMB5AHlAeYB7AHtAe4B3QFLAkwCTQJwAm8CcQJyAnMC8wH0AfYB9QH3AfgB+QH6AfsB/AH9Af4B/wEAAj8CRQJGAkcCSQJKAk4CTwJQAlECUgJTAlUCVAJWAlcCWAJZAloCfAJ9An4CbQJuAnQCdQJ2AncCeAJ5AnoCewJ/AoACgQKCAoMChAKFAoYCiwKMAo0CjgKPApAC+QL6AvsC/AL9Av4C/wIEAwUDBgMHAwgDHQMeAx8DIAMNAxgDIQM4AzkDOgM7AzwDPQM+Az8DQANBA0IDQwNEA0UDRgNHA0gDSQNKA0sDTANOA08DUANRA1MDVANVA1YDVwNYA1kDWgNbA1wDXQNeA18DYANkA2UDZgNnA2gDaQNqA2sDbANtA24DbwNwA3EDcgNzA3sDfAN9A34DfwOBA4IDgwOEA4UDhgOHA4gDiQOKA4sDjAONA44DjwOQA5EDkgOTA5QDlQOWA5cDmAOgAw=='; // 0x101bd278, 518 entries
const DRUM_MICROX_TO_X50 = 'AAAAAAAAAAAAAAAACAAJAAoACwAMAA0ADgAPABAAEQASABMAAQEAAf8AAAH/AAABAQEBAQEBAQEDAQMBBgEDARQAAQECAQMBBAEAAQUBBgEdABcAFwAdACkABgEfAB4AIAAXACAAHgApACIAIgAfACsAHwAhABcAGgAEARcAFQAUABYAGgAbABgAGQAZABkAHAAUABcAKQAiACIAKQAjACsALAArACQAJQAmACsAMAAlACYABwAwABkAJwAoACkAAQEBASoAKwApACwALQAuAC8AMAArADEAMgArADMACAA0ABYAFAAGAQMBFQAVABcAHQApACIALQApACQALQAVAC8AIQApACAAFQAvAC8ANQA2ADcAOAA5ADoAOwBBAEIARQBGAEcASABJAEoASwBMAE0ATgBPAFAAUQBSAFMAVABVAFYAVwBYAFkAWgBbAFwAXgBzAAcBCQEJAQoBBwEIAQcBjQBsAF8AXwBuAGwAjQBCAI4ACgGOAFQAUQB8AG0ATgCOAI4AdAB1AHEAIAHQAHYAYABiAGQAZQCBAGYAagBnAGsAaABuAF8ACwF7AG8AeQBwAGkAcgB4AHoAdwB8AIkAcwB/AHMAfwCHAH0AfQCPAGMAbwBvABoBegBsAH0AfgCPAHwAUQB/AIAAgQCCAIMAhACFAIYAhwCIAIkAigCLAIwAjgCJAHkAjwCQAJEAcwCPAGwAWwBbAF8AJAEMASMBbAEnAWwBJAEnAScBJAGSAJMAlACVAJYAlwCYAJkAmgCeAJ8AoAChAKIAowCkAKUApgCnAKgAqQAOAQ4BDgEOAQ4BcQF4ARgBGQEZARkBMQAxAOEBqgCrAKwArQCuAK8AsACxALIAswC0ALUAtgC3ABEBEgHJAMoAxQDGAMYAygDLAMcADwEQAcwAzQDOAN0AzAC8ANIA0wDUANUA0wDdANgA2QDZAN0A4wDRANoAHQHNAM0A3ADbAN4AwgDXANYAwwDDANYAxADeANIA3ADTAN8AEAEQAc8AzwDPANAA4QDSANsAvADkAM0A2wDNAOEAzADhANsA4ADgAOEAHgHjAOQA3AAeAQ8B4QDgAOAA5AAkAbAB5ADhAOIA3wDbAOUA3QDlAHcB7AF3AekBgwHiAOIABQIFAuYA5wDoAOkA6gDsAO0A7gDvAPAAvAD0AOEA8gDzAPQA7gATARMBEwH0APUA8QDrAPIA9gD2APcA9wDPAIkB+AD5APoA+wD8AP0A/gA/AUEBWwFAAUUBRgFHAUgBSQFKAUsBTAFNAU4BTwFQAVEBUgFTAVQBVQHNAVEBVAFVAVUBVgFXAVgBVgFXAVgBWAFiAWMBZQFkAWYBZwFoAWkBagFrAWwBbQFuAW8BawFkAWQBZAFkAWsBZAFoAWcBZwFbAeAB4AFpAWkBawFrAWsBZwFoAWgBaAFoAW0BaQFqAWsBZAFpAWsBZAFkAW0BagFrAWQBaAFiAWQBaAFkAWQBcQFxAXEBeQFyAWQBRQFNAVYBWQFWAXABeQFWATEAYwFpAWkBaQFpAWMBVgFXAVgBWAEgAXEBcgFzARQBdAF1AVoBWwFcAXYBdwF4AXkBegF7AX0BfAF+AX8BgAGBAYIBVgFZAVgBawGVAZYBUQFkAVUBHQEdAVkBVAFbAVQBTwHPAMsBhgGHAV4BXQFfAWABYQGIAYkBigGLAYwBjQGOAY8BgwGEAYUBkAGRAZIBkwGUAZUBlgGXAbMBHwHfAJcBmAGZAZoBmwGcAZ0BDQFEAUQBRAFEAbMBQgFyAHIAZQAdAUMBQgGTAYQAVQBVAKABoAFEAaABFAEUARQBFAFIAUkBSgFLAXYBdwEVARUBdwEcAegB6QHPAM8AgQGBAYEBgQEfASABIAGBASIBgQGCARcBFwGzAYoBgAGKAYEBlgGVAYgBigGJAY4BjgGEAYMBhAFzARYBGwEoASkBKgErASwBLQEuAS8BMAExATIBMwE0ATUBNgE3ATgBOQE+AT4BrgE8AToBqQE8ATwBOwE9AToBOgE7ATwBPQE+AZ4BnwGgAaEBogGjAaQBpAGEAYQBIgGlAaYBpwGoAakBpQGwAbABrgGuAaYBrgGuAacBpQGmAagBpQGvAa8BrQGvAa8BpQGwAaoBqwGsAa0BsAGwAa0BtwG1AbYBtgGwAa4BpQGlAaUBpQGlAaYBpQGlAaYBpgGmAagB2QH4AbEBsgGzAbQBtQG2AbcBuAG5AboBuwG8Ab0BvgG/AcABwQHCAcMBxAHFAeEBxgHHAcgByQEhAcoBywHMAc0BzgHPAdAB0QHSAdMB1AHVAdYB1wHUAaQBJwHYAdkB2gHbAdwB3QHeAd8B4AHhAeIB4wHkAeUB5gHnAegB6QHfAeMB5AHhAdoB6AHpAeoB6wHsAewB7QHuAe8B8AHxAfIB8wH0AfUB9gH3AfgB+QH6AfsB/AH9Af4B/wEAAgECAgIDAgQCJgElASYBJgEnAbEBsQEFAg=='; // 0x101bd688, 929 entries
// GENERATED END cross-model maps

const mapCache = {};
function u16map(name, b64s) {
  if (!mapCache[name]) {
    const b = Uint8Array.from(atob(b64s), (c) => c.charCodeAt(0));
    const out = new Uint16Array(b.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = b[2 * i] | (b[2 * i + 1] << 8);
    mapCache[name] = out;
  }
  return mapCache[name];
}
const PROGRAM_MAP = { X50: () => u16map('px', PROGRAM_X50_TO_MICROX), microX: () => u16map('pm', PROGRAM_MICROX_TO_X50) };
const DRUM_MAP = { X50: () => u16map('dx', DRUM_X50_TO_MICROX), microX: () => u16map('dm', DRUM_MICROX_TO_X50) };
const PROGRAM_SAMPLE_OFFSETS = [0x86, 0x8a, 0x120, 0x124];

function checkModel(m) {
  if (m !== 'microX' && m !== 'X50') throw new Error(`unknown model ${m}`);
}

/** Program: remap the multisample numbers with a u16 map, as FUN_1007ce50 does (in place). */
function remapProgram(d, map) {
  const mode = d[0x6c] & 3;
  if (mode === 2) return d; // Drums
  const n = mode === 1 ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const o = PROGRAM_SAMPLE_OFFSETS[i];
    const old = ((d[o] & 0x3f) << 8) | d[o + 1];
    const v = old < map.length ? map[old] : 0;
    d[o] = (d[o] & 0xc0) | ((v >> 8) & 0x3f); // start offset / reverse bits kept
    d[o + 1] = v & 0xff;
  }
  return d;
}

/** Drum kit: remap both sample numbers of every key (in place). korgBugs: Korg's addresses, one byte early. */
function remapKit(d, map, korgBugs) {
  const offs = korgBugs ? [1, 0x0d] : [2, 0x0e];
  for (let k = 0; k < 128; k++) {
    for (const off of offs) {
      const p = 0x10 + 0x20 * k + off;
      const old = (d[p] << 8) | d[p + 1];
      const v = old < map.length ? map[old] : 0;
      d[p] = v >> 8;
      d[p + 1] = v & 0xff;
    }
  }
  return d;
}

/**
 * Convert one item between the X50 and the microX the way Korg's editor does when it loads the other model's file.
 * Programs: multisample numbers; drum kits: sample numbers; everything else is returned unchanged (as a copy).
 * opts.korgBugs: drum kits with Korg's one-byte-early addresses; opts.map: 'program' | 'drumkit' forces a map.
 */
export function convertModel(object, data, from, to, opts = {}) {
  checkModel(from);
  checkModel(to);
  const d = Uint8Array.from(data);
  if (from === to) return d;
  const kind = opts.map || object;
  if (object === 'program') return remapProgram(d, (kind === 'drumkit' ? DRUM_MAP : PROGRAM_MAP)[from]());
  if (object === 'drumkit') return remapKit(d, DRUM_MAP[from](), !!opts.korgBugs);
  return d;
}

// ---------------------------------------------------------------- layouts

const itemsSec = (object, from, count, bank) => ({ kind: 'items', object, from, count, bank });
const ALL_ITEMS = [
  itemsSec('combination', 0, 384), itemsSec('multi', 0, 128), itemsSec('program', 0, 640),
  itemsSec('drumkit', 0, 40), itemsSec('arppattern', 0, 251), itemsSec('extcontrol', 0, 64),
];
const CURRENT_AND_STATES = [
  ...OBJ_OF_STATE.map((object) => ({ kind: 'current', object })),
  ...OBJ_OF_STATE.map((object) => ({ kind: 'state', object })),
];
const TAIL = [{ kind: 'pad', n: 2 }, { kind: 'mode' }, { kind: 'pad', n: 3 }];

/** Default trx selection from what the caller has: whole banks; a single bank when every item is in it. */
function defaultSelection(model, have, items, global) {
  const oneBank = (object, banks) => {
    const b = [...new Set(items.filter((it) => it.object === object).map((it) => it.bank ?? 0))];
    return b.length === 1 && b[0] >= 0 && b[0] < banks ? b[0] : -1;
  };
  return {
    combiBank: oneBank('combination', 3), combiCount: have.combination ? 128 : 0,
    multiBank: -1, multiCount: have.multi ? 128 : 0,
    programBank: oneBank('program', 5), programCount: have.program ? 128 : 0,
    drumkits: have.drumkit ? 40 : 0, arps: have.arppattern ? 251 : 0,
    ext: have.extcontrol ? (model === 'X50' ? 0 : 64) : 0, global: global ? 1 : 0,
  };
}

function selectionBytes(s) {
  return [s.combiBank, s.combiCount, s.multiBank ?? -1, s.multiCount, s.programBank, s.programCount,
    s.drumkits, s.arps, s.ext, s.global ? 1 : 0, 0, 0].map((v) => v & 255);
}

function selectionFrom(b, o) {
  return {
    combiBank: s8(b[o]), combiCount: b[o + 1], multiBank: s8(b[o + 2]), multiCount: b[o + 3],
    programBank: s8(b[o + 4]), programCount: b[o + 5], drumkits: b[o + 6], arps: b[o + 7], ext: b[o + 8],
    global: b[o + 9],
  };
}

/** Korg's limits for a trx selection (the writer refuses, the reader rejects). */
function selectionOk(s) {
  return s.combiCount <= 128 && s.multiCount <= 128 && s.programCount <= 128 && s.drumkits <= 40 &&
    s.arps <= 251 && s.ext <= 64 && s.combiBank >= -1 && s.combiBank <= 2 && s.programBank >= -1 && s.programBank <= 4;
}

function trxLayout(s) {
  const out = [{ kind: 'selection' }];
  if (s.combiCount) for (const b of s.combiBank < 0 ? [0, 1, 2] : [s.combiBank]) out.push(itemsSec('combination', b * 128, s.combiCount));
  if (s.multiCount) out.push(itemsSec('multi', 0, s.multiCount));
  if (s.programCount) for (const b of s.programBank < 0 ? [0, 1, 2, 3, 4] : [s.programBank]) out.push(itemsSec('program', b * 128, s.programCount));
  if (s.drumkits) out.push(itemsSec('drumkit', 0, s.drumkits));
  if (s.arps) out.push(itemsSec('arppattern', 0, s.arps));
  if (s.ext) out.push(itemsSec('extcontrol', 0, s.ext));
  out.push(...CURRENT_AND_STATES);
  if (s.global) out.push({ kind: 'global' }, { kind: 'pad', n: 2 });
  out.push({ kind: 'mode' }, { kind: 'pad', n: 3 }, { kind: 'knobs' });
  return out;
}

function layout(type, { old = false, selection = null } = {}) {
  switch (type.key) {
    case 'Xall': return [...ALL_ITEMS, ...CURRENT_AND_STATES, { kind: 'global' }, ...TAIL, ...(old ? [] : [{ kind: 'knobs' }])];
    case 'trx': return trxLayout(selection);
    case 'X1prog': case 'X1combi': case 'X1multi':
      return [{ kind: 'current', object: type.object }, { kind: 'state', object: type.object }];
    case 'Xbankprog': case 'Xbankcombi': return [itemsSec(type.object, 0, 128, null)];
    default: return type.single ? [itemsSec(type.object, 0, 1, null)] : [itemsSec(type.object, 0, type.count)];
  }
}

const secSize = (s) => {
  switch (s.kind) {
    case 'items': return s.count * ITEM_SIZES[s.object];
    case 'current': return ITEM_SIZES[s.object];
    case 'state': return STATE;
    case 'global': return ITEM_SIZES.global;
    case 'pad': return s.n;
    case 'mode': return 1;
    case 'knobs': return KNOBS;
    case 'selection': return 12;
    default: return 0;
  }
};

// ---------------------------------------------------------------- reading

/** A native file inside a VST fxp / fxb opaque chunk ("CcnK"), as Korg's loader accepts it. */
function unwrap(bytes) {
  if (bytes.length >= 0x1c && ascii(bytes, 0, 4) === 'CcnK') {
    const fx = ascii(bytes, 16, 4);
    if (fx === 'KX25' || fx === 'KX50') {
      const kind = ascii(bytes, 8, 4);
      if (kind === 'FBCh') return { inner: bytes.subarray(0xa0), vst: 'fxb' };
      if (kind === 'FPCh') return { inner: bytes.subarray(0x3c), vst: 'fxp' };
    }
  }
  return { inner: bytes, vst: null };
}

/** Header checks of FUN_1007d9b0: id, model, size field at or above the type's minimum. */
function parseHeader(b) {
  if (!b || b.length < HEADER) return null;
  const id = ascii(b, 0, 4);
  const type = Object.values(FILE_TYPES).find((t) => t.id === id);
  if (!type) return null;
  const mid = ascii(b, 16, 4);
  let model = mid === 'KX25' ? 'microX' : mid === 'KX50' ? 'X50' : null;
  if (!model) return null;
  const size = be32(b, 4);
  let version = be32(b, 8);
  let old = false;
  if (size < type.minSize) {
    if (type.key !== 'Xall' || size < XALL_OLD_MIN) return null;
    old = true; // old .Xall: no knob block; Korg reads it as microX, version 0
    model = 'microX';
    version = 0;
  }
  return { type, model, size, version, old };
}

const asBytes = (b) => (b instanceof Uint8Array ? b : b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b || []));
const stem = (fileName) => (fileName ? String(fileName).split(/[\\/]/).pop().replace(/\.[^.]*$/, '') : null);

/** { type, model, name } of a microX / X50 editor file (VST chunks included), or null. */
export function identifyKorgFile(bytes, fileName) {
  const { inner } = unwrap(asBytes(bytes));
  const h = parseHeader(inner);
  if (!h) return null;
  const name = h.type.single && inner.length >= HEADER + 16 ? itemName(inner.subarray(HEADER)) : stem(fileName);
  return { type: h.type.key, model: h.model, name };
}

/**
 * Read a microX / X50 editor file. Items come back in file order as { object, data, bank, index, name }: bank is the
 * bank number (0 = A) for programs and combis and 0 for the others; bank / index are null where the file stores no
 * position (.Xbankprog / .Xbankcombi banks, .X1dkit / .X1apat / .X1extc). A file of the other model is converted to
 * `model` (programs and drum kits, flag `converted`). Returns null for anything Korg's editor would refuse.
 */
export function readKorgFile(bytes, fileName, { model = 'microX', korgBugs = false } = {}) {
  checkModel(model);
  const { inner, vst } = unwrap(asBytes(bytes));
  const h = parseHeader(inner);
  if (!h) return null;
  const { type } = h;
  let selection = null;
  if (type.key === 'trx') {
    if (inner.length < HEADER + 12) return null;
    selection = selectionFrom(inner, HEADER);
    if (!selectionOk(selection)) return null;
  }
  const secs = layout(type, { old: h.old, selection });
  const need = secs.reduce((n, s) => n + secSize(s), 0);
  if (inner.length < HEADER + need) return null;

  const res = { type: type.key, ext: type.ext, label: type.label, model, fileModel: h.model, version: h.version,
    converted: h.model !== model, vst, name: null, items: [] };
  const conv = (object, data, how) => {
    if (h.model === model || !how) return data;
    return convertModel(object, data, h.model, model, { korgBugs, map: how });
  };
  // which items Korg's loader converts, and with which map (see KORG_BUGS)
  const howFor = (object, where) => {
    if (object === 'drumkit') return 'drumkit';
    if (object !== 'program') return null;
    if (!korgBugs) return 'program';
    if (where === 'items' && (type.key === 'Xallprog' || type.key === 'Xbankprog')) return null;
    if (where === 'items' && type.key === 'trx') return 'drumkit';
    return 'program';
  };
  let p = HEADER;
  for (const s of secs) {
    const n = secSize(s);
    const chunk = inner.subarray(p, p + n);
    switch (s.kind) {
      case 'items': {
        const size = ITEM_SIZES[s.object];
        for (let i = 0; i < s.count; i++) {
          const pos = s.from + i;
          let data = Uint8Array.from(chunk.subarray(i * size, (i + 1) * size));
          const how = howFor(s.object, 'items');
          data = conv(s.object, data, how);
          const item = { object: s.object, data, bank: null, index: null, name: itemName(data) };
          if (s.bank === undefined) { // a section with known positions
            item.bank = BANKED[s.object] ? pos >> 7 : 0;
            item.index = BANKED[s.object] ? pos & 127 : pos;
          } else if (!type.single) item.index = pos; // a bank file: number within the bank, bank not stored
          if (h.model !== model && how) item.converted = true;
          res.items.push(item);
        }
        break;
      }
      case 'current':
        (res.current ||= {})[s.object] = conv(s.object, Uint8Array.from(chunk), howFor(s.object, 'current'));
        break;
      case 'state': (res.state ||= {})[s.object] = Array.from(chunk); break;
      case 'global': res.global = Uint8Array.from(chunk); break;
      case 'mode': res.mode = chunk[0]; break;
      case 'knobs': res.knobs = h.version >= 1 ? Uint8Array.from(chunk) : new Uint8Array(KNOBS); break;
      case 'selection': res.selection = selection; break;
      default: break;
    }
    p += n;
  }
  if (type.key === 'Xall' && h.old) res.knobs = new Uint8Array(KNOBS);
  if (type.key === 'X1prog' || type.key === 'X1combi' || type.key === 'X1multi') {
    const st = res.state[type.object];
    const data = Uint8Array.from(res.current[type.object]);
    const item = { object: type.object, data, bank: st[0], index: st[1], name: itemName(data) };
    if (h.model !== model && howFor(type.object, 'current')) item.converted = true;
    res.items.push(item);
  }
  res.name = type.single ? res.items[0]?.name ?? null : stem(fileName);
  return res;
}

// ---------------------------------------------------------------- writing

function pickItems(items, object) {
  const size = ITEM_SIZES[object];
  const list = (items || []).filter((it) => it && it.object === object);
  for (const it of list) {
    if (!it.data || it.data.length !== size) throw new Error(`${object} data must be ${size} bytes`);
  }
  return list;
}

const posOf = (it) => (BANKED[it.object] ? (it.bank ?? 0) * 128 + (it.index ?? 0) : (it.index ?? 0));

/**
 * Write a microX / X50 editor file, byte for byte as Korg's editor does.
 * opts: { model = 'microX', items: [{ object, data, bank, index }], current: { program, combination, multi },
 *   state: { program, combination, multi } (8 bytes each, or [bank, number]), mode, knobs (0x80), global (850),
 *   selection (trx: see readKorgFile), bank (.Xbankprog / .Xbankcombi) }.
 * Missing parts are filled: an item with blankItem() (zeros, 16-space name), the global with 850 zeros, a state with
 * [bank, number] of the single item or zeros, a current item with the item at its state's position or a blank one,
 * mode with 2 (PROG PLAY), knobs with 0x80 zeros (nothing stored). Throws on bad sizes or a trx selection past
 * Korg's limits (Korg's "save native failed").
 */
export function writeKorgFile(typeOrExt, opts = {}) {
  const type = findFileType(typeOrExt);
  if (!type) throw new Error(`unknown microX file type ${typeOrExt}`);
  const model = opts.model || 'microX';
  checkModel(model);
  const items = opts.items || [];
  const have = {};
  for (const o of OBJECTS) have[o] = items.some((it) => it && it.object === o);
  const global = opts.global ?? items.find((it) => it && it.object === 'global')?.data ?? null;
  if (global && global.length !== ITEM_SIZES.global) throw new Error('global data must be 850 bytes');

  let selection = null;
  if (type.key === 'trx') {
    selection = { ...defaultSelection(model, have, items, global), ...(opts.selection || {}) };
    // multis always start at 000 (Korg's writer would read past its 128 multis for a multi bank above 0)
    if (!selectionOk(selection) || selection.multiBank > 0) throw new Error('trx selection past Korg\'s limits');
  }
  // flat lists per object
  const flat = {};
  const flatOf = (object) => {
    if (flat[object]) return flat[object];
    const arr = new Array(ITEM_COUNTS[object]).fill(null);
    for (const it of pickItems(items, object)) {
      const pos = posOf(it);
      if (pos >= 0 && pos < arr.length) arr[pos] = it.data;
    }
    return (flat[object] = arr);
  };
  const stateOf = (object) => {
    const st = opts.state?.[object];
    if (st) {
      const out = new Array(STATE).fill(0);
      for (let i = 0; i < Math.min(STATE, st.length); i++) out[i] = st[i] & 255;
      return out;
    }
    const single = type.single && type.object === object ? pickItems(items, object)[0] : null;
    return [single?.bank ?? 0, single?.index ?? 0, 0, 0, 0, 0, 0, 0];
  };
  const currentOf = (object) => {
    const c = opts.current?.[object];
    if (c) {
      if (c.length !== ITEM_SIZES[object]) throw new Error(`current ${object} must be ${ITEM_SIZES[object]} bytes`);
      return c;
    }
    if (type.single && type.object === object) {
      const it = pickItems(items, object)[0];
      if (it) return it.data;
    }
    const st = stateOf(object);
    const pos = BANKED[object] ? st[0] * 128 + st[1] : st[1];
    return flatOf(object)[pos] || blankItem(object);
  };
  // bank files: one bank of 128 by number within the bank
  let bankFile = null;
  if (type.key === 'Xbankprog' || type.key === 'Xbankcombi') {
    const list = pickItems(items, type.object);
    const bank = opts.bank ?? opts.state?.[type.object]?.[0] ?? list.find((it) => it.bank != null)?.bank ?? 0;
    bankFile = new Array(128).fill(null);
    for (const it of list) {
      if (it.bank != null && it.bank !== bank) continue;
      if (it.index >= 0 && it.index < 128) bankFile[it.index] = it.data;
    }
  }

  const secs = layout(type, { selection });
  const body = secs.reduce((n, s) => n + secSize(s), 0);
  const out = new Uint8Array(HEADER + body + 4);
  for (let i = 0; i < 4; i++) out[i] = type.id.charCodeAt(i);
  putBe32(out, 4, out.length - 8);
  putBe32(out, 8, 1);
  for (let i = 0; i < 4; i++) out[16 + i] = MODEL_IDS[model].charCodeAt(i);
  let p = HEADER;
  for (const s of secs) {
    const n = secSize(s);
    switch (s.kind) {
      case 'items': {
        const size = ITEM_SIZES[s.object];
        let src;
        if (bankFile) src = bankFile;
        else if (type.single) src = [pickItems(items, s.object)[0]?.data || null];
        else src = flatOf(s.object).slice(s.from, s.from + s.count);
        for (let i = 0; i < s.count; i++) out.set(src[i] || blankItem(s.object), p + i * size);
        break;
      }
      case 'current': out.set(currentOf(s.object), p); break;
      case 'state': out.set(stateOf(s.object), p); break;
      case 'global': if (global) out.set(global, p); break;
      case 'mode': out[p] = (opts.mode ?? 2) & 255; break;
      case 'knobs': if (opts.knobs) out.set(opts.knobs.subarray ? opts.knobs.subarray(0, KNOBS) : opts.knobs.slice(0, KNOBS), p); break;
      case 'selection': out.set(selectionBytes(selection), p); break;
      default: break;
    }
    p += n;
  }
  return out;
}
