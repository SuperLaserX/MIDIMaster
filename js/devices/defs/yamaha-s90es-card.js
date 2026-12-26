// Yamaha S90 ES: its files on a USB device (yamaha-motif-card.js), from files of its operating system 1.03. It has no songs and patterns: its
// Sequence Play plays MIDI files, one after the other in a chain.
import def from './yamaha-s90es.js';
import { motifCard } from './yamaha-motif-card.js';
import { PARTS } from './yamaha-motif-files.js';

export const card = motifCard({
  def, name: 'S90 ES', product: ' 8E24', letter: 'S', sizes: { NVC: 956 }, system: 4128, arpMemory: 0x8c5b1a4c, waveforms: false,
  parts: { all: ['NVC', 'DVC', 'PVC', 'PFM', 'MST', 'ARP', 'SQC', 'MLT', 'WFM', 'SYS'], voices: PARTS.voices, chain: ['SQC', 'WFM'] },
  file: 'S90ES', media: 'USB device', offline: 'arpeggios and the chain of Sequence Play', rest: 'voices, performances, Multis, masters, arpeggios, the chain and system settings', alone: 'The voices and the chain',
  types: 'AllVoice, Chain',
});
