// The Sample files page of Akai's S5000 / S6000, Z4 / Z8 and MPC4000: they keep samples as WAV files on DOS disks, so the files
// go both ways as they are, loops and base note in the 'smpl' chunk with them. No sound goes over their MIDI.
// What each takes was tried with its own OS on a disk image in the emulator (tools/akai/check_wav_disk.mjs); docs/devices/samples-as-wav.md.
import { samplesPage } from '../../core/sample/page.js';
import { wavBytes } from '../../core/sample/file.js';
import { carry } from '../../core/sample/loops.js';

const S5000 = { key: 'unit', label: 'S5000/S6000', rates: { min: 4000, max: 65535 }, choices: [11025, 22050, 32000, 44100, 48000], bits: [16], also: [8], float: false, channels: 2, plain: true, even: true };
const Z48 = { key: 'unit', label: 'Z4/Z8', rates: { min: 4000, max: 96000 }, choices: [11025, 22050, 32000, 44100, 48000, 88200, 96000], bits: [16, 24], float: false, channels: 2, plain: true };
const MPC = { ...Z48, label: 'MPC4000' };

export const NAME = {
  length: 20, chars: (c) => c >= 32 && c < 127 && !'"*/:<>?\\|'.includes(String.fromCharCode(c)), warn: 'name over 20 characters',
  help: 'Up to 20 characters. Not " * / : < > ? \\ |',
};
const CLOSE = ['Eject the disk safely on this computer.', 'Put it back into the unit.'];
const EXTRA = 'Programs find their samples by name: a sample with a new name is missing in the programs that use it. A file that replaces another of the same name is used by those programs with its own length, loop and base note. Only WAV files are changed here, never programs or multis.';

const GUIDES = {
  s5000: [
    { title: 'Load samples', steps: ['Press [LOAD].', 'Press DISK LIST and select the disk.', 'Select the sample. OPEN FOLDER and CLOSE FOLDER move through the folders.', 'Press LOAD, then THIS SAMPLE or ALL SAMPLES.', 'Press EXECUTE. CLEAR MEMORY empties the memory first.'] },
    { title: 'Save samples', steps: ['Press [SAVE].', 'Select the disk, then the samples.', 'Save them. The unit saves a sample as a WAV file with its loop and base note.'] },
  ],
  z48: [
    { title: 'Load a sample', steps: ['Press [LOAD].', 'Set View to SAMPLES.', 'Turn the [JOG] dial at Disk, select the disk and press CLOSE.', 'Select the folder, then the file.', 'Press DO IT. Assign adds the sample to a program or, with NONE, only loads it.', 'Press DO IT again.'] },
    { title: 'Load a whole folder', steps: ['Press [LOAD] and set View to FOLDERS.', 'Select the folder and press DO IT.', 'Set Load to SAMPLES, then press LOAD.'] },
    { title: 'Save samples', steps: ['Press [SAVE].', 'Select the disk and the folder.', 'Save the samples. The unit saves a sample as a WAV file with its loop and base note.'] },
  ],
  mpc: [
    { title: 'Load a sample', steps: ['Open the LOAD page.', 'Select the disk, the folder and the sample.', 'Press DO IT [F6]. The sample can be added to a program there.'] },
    { title: 'Save samples', steps: ['Open the SAVE page.', 'Select the disk and the folder, then save the samples. The unit saves a sample as a WAV file with its loop and base note.'] },
  ],
};

/** Sounds of our own for demo mode. */
export function demoFiles() {
  const make = (rate, s, fn, ch = 1) => Array.from({ length: ch }, (_, c) => Float32Array.from({ length: Math.round(rate * s) }, (_x, i) => fn(i / rate, c)));
  const kick = (t) => Math.sin(2 * Math.PI * (45 * t + 9 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9);
  const tone = (t, c) => 0.5 * Math.sin(2 * Math.PI * (220 + c) * t) * (0.6 + 0.4 * Math.exp(-t * 4));
  const file = (channels, rate, bits, float) => wavBytes({ channels, rate, bits, float });
  const looped = file(make(44100, 1, tone), 44100, 16); const smpl = new Uint8Array(68); const v = new DataView(smpl.buffer);
  smpl.set([0x73, 0x6d, 0x70, 0x6c]); v.setUint32(4, 60, true); v.setUint32(20, 57, true); v.setUint32(36, 1, true); v.setUint32(52, 22050, true); v.setUint32(56, 44099, true);
  const source = new Uint8Array(looped.length + 68); source.set(looped); source.set(smpl, looped.length);
  return { 'Kick.wav': file(make(44100, 0.6, kick), 44100, 16), 'Keys/Tone A3.wav': carry(looped, source), 'Keys/Wide 24.wav': file(make(48000, 1, tone, 2), 48000, 24), 'Keys/Float.wav': file(make(96000, 0.5, tone, 2), 96000, 32, true) };
}

/** kind: 's5000' | 'z48' | 'mpc' */
export function sampleFilesPage(kind) {
  const use = { s5000: S5000, z48: Z48, mpc: MPC }[kind]; const model = use.label;
  const disk = { s5000: 'a floppy, or another disk with a DOS format', z48: 'a USB disk or another disk with a FAT16 or FAT32 format', mpc: 'a disk with a DOS format' }[kind];
  const again = kind === 's5000' ? ' Empty the memory of the unit before you load the programs again: a sample that is in the memory already is not loaded again.' : '';
  return samplesPage({
    key: 'samplefiles', label: 'Sample files', model, medium: 'disk', path: [], pickerId: `akai-${kind}-samples`, loops: true,
    uses: [use], kinds: [['unit', model, use]], name: NAME, backup: 'MIDIMaster backup', keep: [], replace: true,
    open: [`Save the memory of the ${model}: a disk holds only what was saved.`, `Connect to this computer ${disk}.`, 'Press "Open the disk..." here and select the disk, or a folder of it.'], close: CLOSE,
    openNote: `The ${model} loads and saves samples as WAV files. No sound can be sent over MIDI. A copy of the disk on this computer works as well. If the browser refuses the disk itself, select a folder of it. ${EXTRA}${again} Samples can also be prepared without the disk and saved on this computer.`,
    guide: GUIDES[kind], limitsNote: `Free wave memory is shown on the ${model}, on its LOAD page.`, demo: demoFiles,
  });
}
export const _test = { S5000, Z48, MPC, GUIDES };
