// The backup files of a D-05 (operating system 1.07): patches, reverb types 17-32 and the patterns of its step sequencer, which have
// no MIDI message. In disk mode the unit shows them under BACKUP; it takes them from RESTORE. docs/devices/roland-d50.md, "Backup files".
//   PATCH/U1 ... U8/D05_PATCH_<bank><number>.PRM   16 bytes "D-05" "PCH " 0 0, "PCH0", length, the 448 bytes of a patch
//   PATCH/U1 ... U8/D05_REVERB_17 ... 32.PRM       the same with "REV ", "REV0" and the 188 bytes of a reverb type
//   PATTERN/D05_PTN<bank>_<01-08>.PRM              text
import { fileObject, fileButtons, filesOf, fileText, line, put, get, linesOf, upTo, signed, list } from './roland-air-control.js';
import { notePattern } from './roland-air-notes.js';
import { patchNo, nameOf } from './roland-vsynthxt-vc1.js';
import { TYPE_BYTES, typeName } from './roland-d50-reverb.js';
import { D05_PRESET_NAMES } from './roland-d05-presets.js';

const UNIT = 'D-05', HEADER = 24, PATCH_BYTES = 448, NAME = 16;
const two = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ patches and reverb types
/** The file as the unit reads it: the header, then one part, which can be longer than needed. */
function binary(tag, size, rest) {
  const head = `D-05${tag.padEnd(4)}`, part = `${tag}0`, word = (t, at) => upTo(4).reduce((v, i) => v + t.charCodeAt(at + i) * 2 ** (8 * i), 0);
  const is = (t) => t.length >= HEADER + size && t.startsWith(head) && /^\0{3}/.test(t.slice(8)) && t.slice(16, 20) === part && word(t, 20) >= size && word(t, 20) < t.length;
  return {
    is, ...rest,
    read: (t) => rest.clean(Uint8Array.from(t.slice(HEADER, HEADER + size), (c) => c.charCodeAt(0))),
    write: (d) => Uint8Array.from([...`${head}\0\0\0\0\0\0\0\0${part}`].map((c) => c.charCodeAt(0)).concat([size & 255, size >> 8, 0, 0], Array.from(d.subarray(0, size)))),
  };
}

// ------------------------------------------------------------------ patterns
const SCALES = ['1/4', '1/8', '1/16', '1/32', '1/4 triplet', '1/8 triplet', '1/16 triplet'], PLAY = 'Pattern';
const PATCHES = list('OFF', ...upTo(512).map((i) => `U${(i >> 6) + 1}-${patchNo(i & 63)}`), ...D05_PRESET_NAMES.map((n, i) => `P${(i >> 6) + 1}-${patchNo(i & 63)} ${n}`));
const isOff = (v) => /^OFF/.test(v), hiddenIf = (key) => ({ dynamic: (d) => ({ hidden: !get(STEPS.t, d, key) }) }), switched = { ...list('OFF', 'ON'), control: 'switch' };
const STEPS = notePattern({
  steps: 64, voices: 8, scales: SCALES, scale: 2, last: 16, gate: true, part: 16,
  head: {
    fields: [
      ['ownTempo', 'Own TEMPO', PLAY, switched, 0, 'ON: the pattern has a tempo of its own. OFF: the unit keeps its tempo.', { relayout: true }],
      ['tempo', 'TEMPO', PLAY, 30000, 12000, 'Beats in a minute.', { min: 4000, format: (v) => (v / 100).toFixed(2), parse: (t) => { const v = Math.round(100 * parseFloat(t)); return Number.isFinite(v) ? v : null; }, ...hiddenIf('ownTempo') }],
      ['ownShuffle', 'Own SHUFFLE', PLAY, switched, 0, 'ON: the pattern has a shuffle of its own. OFF: the unit keeps its shuffle.', { relayout: true }],
      ['shuffle', 'SHUFFLE', PLAY, 90, 0, 'Moves every second step. 0 is even.', { min: -90, format: signed, ...hiddenIf('ownShuffle') }],
      ['patch', 'PATCH', PLAY, PATCHES, 0, 'The patch the unit selects with the pattern. OFF: it keeps its patch.', { control: 'select' }],
    ],
    read: (t, d, name, value) => {
      if (name === 'LENGTH') put(t, d, 'length', value);
      if (name === 'TEMPO' && !isOff(value)) { put(t, d, 'ownTempo', '1'); put(t, d, 'tempo', value); }
      if (name === 'SHUFFLE' && !isOff(value)) { put(t, d, 'ownShuffle', '1'); put(t, d, 'shuffle', value); }
      if (name === 'PATCH') put(t, d, 'patch', isOff(value) ? '-1' : value, 1);
    },
    write: (t, d) => {
      const g = (k) => get(t, d, k);
      return line('LENGTH', g('length')) + line('SCALE', g('scale')) + line('TEMPO', g('ownTempo') ? g('tempo') : 'OFF') + line('SHUFFLE', g('ownShuffle') ? g('shuffle') : 'OFF') + line('PATCH', g('patch') ? g('patch') - 1 : 'OFF');
    },
  },
});
// the name stands after the values of the page
const SIZE = STEPS.t.size + NAME, plain = (s) => String(s).replace(/[^ -~]/g, '').trim().slice(0, NAME).trim();
const patternName = (d) => plain(fileText(d.subarray(STEPS.t.size, SIZE)));
const setPatternName = (d, name) => { d.set(Array.from(plain(name).padEnd(NAME), (c) => c.charCodeAt(0)), STEPS.t.size); return d; };
const withName = (values, name) => { const d = new Uint8Array(SIZE); d.set(values); return setPatternName(d, name); };
const PATTERN = {
  what: 'pattern', is: (t) => /^\s*LENGTH\s*=/m.test(t) && /^\s*STEP 1\s*=\s*REST=/m.test(t), numbers: [['Bank', 1, 8], ['Number', 1, 8]], file: (b, n) => `D05_PTN${b}_${two(n)}.PRM`,
  read: (t) => withName(STEPS.read(t), linesOf(t).find(([k]) => k === 'NAME')?.[1] ?? 'Init Pattern'),
  // a step without notes and without TIE is a rest: the unit writes it so
  write: (d) => line('NAME', patternName(d)) + STEPS.write(d).replace(/REST=0 (TIE=0 GATE=\d+)$/gm, 'REST=1 $1'),
};

/** The D-05's definition with its files: Open and Save on the patch and reverb pages, a page for patterns, and .PRM files in the librarian. */
export function withBackupFiles(def) {
  const [patch, reverb] = def.objects;
  const KINDS = {
    [patch.key]: binary('PCH', PATCH_BYTES, { what: 'patch', numbers: [['Bank', 1, 8], ['Number', 1, 8]], file: (b, n) => `D05_PATCH_${b}${n}.PRM`, clean: def._test.clean, name: nameOf }),
    [reverb.key]: binary('REV', TYPE_BYTES, { what: 'reverb type', numbers: [['Reverb type', 17, 32]], file: (n) => `D05_REVERB_${n}.PRM`, clean: (d) => d, name: typeName }),
    pattern: { ...PATTERN, name: patternName },
  };
  const pages = { [patch.key]: patch.page, [reverb.key]: reverb.page ?? reverb.label, pattern: 'Pattern' };
  const pattern = fileObject(UNIT, KINDS.pattern, {
    key: 'pattern', page: pages.pattern, icon: '▦', label: 'Pattern', ...STEPS.page, size: SIZE, init: () => withName(STEPS.t.init(), 'Init Pattern'),
    name: patternName, setName: (d, name) => { setPatternName(d, name); }, nameField: { label: 'Name', length: NAME, get: patternName, set: setPatternName, help: `Up to ${NAME} characters` },
    note: 'A pattern of the step sequencer, as a backup file only: the unit has no message for it. In disk mode, take the file from BACKUP, folder PATTERN. Put the changed file into RESTORE, folder PATTERN.',
  });
  const [files] = filesOf(UNIT, KINDS, (k) => pages[k]), kindOf = (data, key) => KINDS[key].name(data);
  const named = { ...files, patches: (bytes, name) => files.patches(bytes, name).map((p) => ({ ...p, name: kindOf(p.data, p.object) || p.name })) };
  const buttons = (o) => fileButtons(UNIT, KINDS[o.key]).map((b) => (b.label === 'Save .PRM' ? { ...b, title: `A file the unit can restore: put it into RESTORE, PATCH, then the folder of the user bank (U1-U8)` } : b));
  return {
    ...def, files: [named, ...(def.files ?? [])],
    objects: [...def.objects.map((o) => ([patch, reverb].includes(o) ? { ...o, actions: [...(o.actions ?? []), ...buttons(o)] } : o)), pattern],
    _test: { ...def._test, KINDS, STEPS },
  };
}
