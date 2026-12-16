// Korg USB link: the wavestate profile (the wavestate, wavestate SE, wavestate mkII and wavestate module).
//
// The four models share one firmware family (3.2.1: the original on the cm3 board, SE, mkII and module on the cm4)
// and carry byte-identical .proto descriptors, so they share one table (korg-wavestate-api.mjs) and one profile;
// the model is IdentifyServer's product_model_name. Reference: docs/devices/korg-link-products.md, section 3.
import * as WAVESTATE_API from './korg-wavestate-api.mjs';
import { commonProductProfile } from './korg-common-product.mjs';

export const WAVESTATE = commonProductProfile({
  id: 'wavestate',
  device: 'korg-wavestate',
  name: 'wavestate',
  codes: ['x18100'],                       // the firmware's product table, and the wavestate records in a modwave library
  models: ['original', 'SE', 'mkII', 'module'],
  checked: [],                             // no unit has been asked yet
  schema: WAVESTATE_API,
  samples: true,                           // it plays the multisample collections
  product: '|wavestate',                   // its CommonProduct.Product object ("|wavestate|Midi CC Assign|Layers|...")
  servers: ['Korg wavestate', 'wavestate SE', 'wavestate mkII', 'wavestate module'],
  // the sound types its library keeps (the factory files in its firmware), with the unit's own names
  sounds: [
    [5, 'Performance', 'Performance'],
    [4, 'Program', 'Program'],
    [9, 'WaveSequencer', 'Wave Sequence'],
    [13, 'RhythmicStepGeneratorMasterControl', 'Master Lane'],
    [14, 'TimingLane', 'Timing Lane'],
    [15, 'RhythmicStepGeneratorLane', 'Value Lane'],
    [12, 'Effect', 'Effect'],
    [8, 'Scale', 'Scale'],
    [16, 'SoundList', 'Set List'],
    [2, null, 'Multisample'],              // the sample collections' multisamples: listed, no stored file
  ],
});
