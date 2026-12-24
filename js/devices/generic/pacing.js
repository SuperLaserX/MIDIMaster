// How long the queue waits after a message (def.gapAfter): the pause the unit needs once the message has ARRIVED.
//
// The client counts from the moment a message starts to go out, and a MIDI cable takes 0.32 ms a byte: 60 ms after the
// start of a 500-byte sound that sound is still on the wire, and the unit would get the next one without any pause. So
// the time on the way is added here. The definitions below were written before that (2026-12-24) and count it themselves;
// new ones return the pause alone.
const CABLE_COUNTED = new Set(`oberheim-xpander oberheim-matrix12 roland-u110 kawai-k4 kawai-k4r kurzweil-k1000 kurzweil-k1000-os2
kurzweil-k1200 kurzweil-1000px kurzweil-1000sx kurzweil-1000hx kurzweil-1000gx kawai-r100 korg-microx korg-x50 korg-triton-le korg-tr
korg-triton korg-triton-rack korg-triton-studio korg-triton-extreme korg-karma yamaha-an1x yamaha-sy55 yamaha-tg55 yamaha-sy99
yamaha-tg500 yamaha-rm50 boss-dr880 waldorf-m groove-synthesis-3rd-wave groove-synthesis-3rd-wave-8m waldorf-protein
sequential-prophet600-gligli hammond-gm1000 alesis-quadraverb2 lexicon-lxp15 lexicon-lxp1 lexicon-lxp5 lexicon-mpx1 lexicon-mpxg2
digitech-dsp256 digitech-dsp256xl digitech-dsp128plus digitech-meq yamaha-deq7 drawmer-m500 ensoniq-dp2 ensoniq-dp4 ensoniq-dppro
yamaha-spx1000 yamaha-rev5 yamaha-spx990 yamaha-ydg2030 yamaha-ydp2006 sony-dpsd7 sony-dpsr7 sony-dpsm7 sony-dpsf7 sony-hrmp5
sony-dpsv55 sony-dpsv77 elektron-machinedrum elektron-monomachine yamaha-mu100 yamaha-mu128 yamaha-mu1000 yamaha-sw1000xg yamaha-vl1
yamaha-vl1m yamaha-vl7 yamaha-vl70m akai-s900 akai-s950 akai-s1000 akai-s1100 akai-s1100ex akai-cd3000 akai-cd3000i akai-s2800
akai-s3000 akai-s3200 akai-ax73 akai-vx90 cheetah-md16`.split(/\s+/));

/** True when the definition's own gapAfter already holds the message's time on the cable. */
export const countsCable = (id) => CABLE_COUNTED.has(id);

/** ms from the start of `bytes` until the next message may start: 0 when the unit needs no pause. bps: the port's bytes a second. */
export function waitAfter(id, own, bytes, bps) {
  return !(own > 0) || countsCable(id) ? own : own + (bytes.length / bps) * 1000;
}
