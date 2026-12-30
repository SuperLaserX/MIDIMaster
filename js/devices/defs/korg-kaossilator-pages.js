// What the pages Play and Loops of the Kaossilator Pro and Pro+ show; the pages themselves: korg-kaoss-pages.js.
import { toast, formDialog } from '../../core/ui/dom.js';
import { liveCC, loopNote } from './korg-kaossilator-data.js';
import * as L from './korg-kaossilator-loop.js';

export const playOf = (name) => ({
  about: `Touch the pad with the mouse to play the ${name}. The controllers and notes are those of the Global page.`,
  sliders: [['volume', 'Program Volume', 'As the knob PROGRAM VOLUME', 127], ['time', 'Gate Time', 'As the slider GATE ARP TIME'], ['speed', 'Gate Speed', 'As the slider GATE ARP SPEED']], toggles: [['arp', 'Gate Arp', 'As the button GATE ARP']],
  bank: 'Loop', bankTitle: (x) => `Starts or stops the loop, as the button LOOP RECORDER BANK ${x}`, cc: liveCC, note: loopNote,
});
/** A sound that is not a loop of this unit: its length in beats, then the loop; null when it does not go. */
async function ask(sound, title, name) {
  const frames = Math.round((sound.frames * L.RATE) / sound.rate), can = L.beatsFor(frames);
  if (frames > L.MAX_FRAMES) { toast(`The sound is ${(frames / L.RATE).toFixed(1)} seconds long. A loop bank holds ${(L.MAX_FRAMES / L.RATE).toFixed(1)}.`, 'bad', 8000); return null; } if (!can.length) { toast('The sound is too short for a loop.', 'bad', 6000); return null; }
  const r = await formDialog(`Send ${title} to ${name}`, [{ key: 'beats', label: 'Length', type: 'select', value: String(L.likelyBeats(frames)), options: can.map((b) => ({ value: String(b), label: `${b} beat${b === 1 ? '' : 's'} (${((b * 60 * L.RATE) / frames).toFixed(1)} BPM)` })) }], 'Next', 'The unit fits the loop to its tempo by its length in beats.');
  return r ? L.soundLoop(sound, Number(r.beats)) : null;
}
export const LOOPS = {
  page: 'Loops', name: 'Loop', noun: 'loop', plural: 'loops', toWav: L.loopWav, fromWav: L.wavLoop, readBankHead: L.readBankHead, readBank: L.readBank, writeBank: L.writeBank, ask,
  about: 'The four loop banks: save them as WAV files, send sounds into them. The unit forgets its loops when it is switched off.',
  readTitle: 'Read what the four banks hold: length and tempo', saveTitle: 'Save the loop as a WAV file. It keeps the tempo and length, so the same loop can go back',
  columns: [['Loop', (d) => L.headText(L.readHead(d))], ['Plays', (d) => { const n = L.readHead(d).now; return `${n} beat${n === 1 ? '' : 's'}`; }], ['Level', (d) => String(L.readHead(d).level)]],
  facts: (d) => { const x = L.readHead(d); return { play: x.frames, loop: true, title: `${x.bpm.toFixed(1)} BPM`, category: 'beat-groove', settings: { Loop: { Length: `${x.beats} beats, ${(x.frames / L.RATE).toFixed(2)} s`, Tempo: `${x.bpm.toFixed(1)} BPM` } } }; },
};
