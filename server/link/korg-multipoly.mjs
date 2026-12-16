// Korg USB link: the multi/poly profile (the multi/poly and multi/poly module).
//
// Both models run firmware 1.1.2 on the cm4 board and carry byte-identical .proto descriptors, so they share one
// table (korg-multipoly-api.mjs) and one profile; the model is IdentifyServer's product_model_name.
// Reference: docs/devices/korg-link-products.md, section 4.
import * as MULTIPOLY_API from './korg-multipoly-api.mjs';
import { commonProductProfile } from './korg-common-product.mjs';

export const MULTIPOLY = commonProductProfile({
  id: 'multipoly',
  device: 'korg-multipoly',
  name: 'multi/poly',
  // its firmware's product table names it "MultiPoly", "Mpx" where the modwave's names it "modwave", "x19110"
  // (the code is read from that table's layout; a unit has not confirmed it yet)
  codes: ['Mpx'],
  models: ['original', 'module'],
  checked: [],                             // no unit has been asked yet
  schema: MULTIPOLY_API,
  samples: false,                          // analog-modelling and wavetable oscillators only: no sample collections
  product: '|MultiPoly',                   // its CommonProduct.Product object (from the firmware's names; to check)
  servers: ['multipoly', 'multipoly module'],
  // the sound types its library keeps, with the unit's own names
  sounds: [
    [5, 'Performance', 'Performance'],
    [4, 'Program', 'Program'],
    [18, 'KaossPhysics', 'Kaoss Physics'],
    [17, 'MultiLaneStepSequencer', 'Motion Sequence'],
    [13, 'RhythmicStepGeneratorMasterControl', 'Master Lane'],
    [14, 'TimingLane', 'Timing Lane'],
    [15, 'RhythmicStepGeneratorLane', 'Value Lane'],
    [19, 'WaveTable', 'WaveTable'],
    [12, 'Effect', 'Effect'],
    [8, 'Scale', 'Scale'],
    [16, 'SoundList', 'Set List'],
  ],
});
