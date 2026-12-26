// Yamaha Motif ES: its card files (yamaha-motif-card.js), from files of its operating system 1.08.
import def from './yamaha-motif-es.js';
import { motifCard } from './yamaha-motif-card.js';

export const card = motifCard({
  def, name: 'Motif ES', product: 'A0745', letter: 'W', system: 0xcc20, templates: 32, arpMemory: 0x8c6e1a48, waveforms: true, file: 'MOTIFES', media: 'memory card or USB device',
  offline: 'songs, patterns, waveforms and arpeggios', rest: 'voices, performances, masters, arpeggios, waveforms and system settings', alone: 'Songs, patterns, arpeggios and waveforms',
  types: 'AllVoice, AllSong, AllPattern, UserARP, AllWaveform',
});
