// Korg USB link: the modwave profile (the modwave, modwave mkII and modwave module).
//
// The three models share one firmware family (2.2.1: the original on the cm3 board, mkII and module on the cm4) and
// carry byte-identical .proto descriptors, so they share one table (korg-modwave-api.mjs) and one profile; the
// model is IdentifyServer's product_model_name. Checked on the user's modwave (original, 2.1.8) with reads only.
// Reference: docs/devices/korg-link-products.md, section 2.
import * as MODWAVE_API from './korg-modwave-api.mjs';
import { commonProductProfile } from './korg-common-product.mjs';

export const MODWAVE = commonProductProfile({
  id: 'modwave',
  device: 'korg-modwave',
  name: 'modwave',
  codes: ['x19110'],                       // IdentifyServer on the unit; the firmware's product table; the Editor/Librarian
  models: ['original', 'mkII', 'module'],
  checked: ['2.1.8'],                      // the user's unit (GetCategoryNames is a 2.2 call: 2.1.8 has no such method)
  schema: MODWAVE_API,
  samples: true,                           // its sample oscillator plays the multisample collections
  product: '|modwave',                     // its CommonProduct.Product object (storage type "Product" on the unit)
  servers: ['Korg modwave', 'modwave mkII', 'modwave module'],
  // the sound types the library keeps, in the order of the Editor/Librarian's backup, with the unit's own names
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
    [2, null, 'Multisample'],              // the sample collections' multisamples: listed, no stored file
  ],
});
