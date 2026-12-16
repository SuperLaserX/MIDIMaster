// Korg USB link: what the modwave, wavestate and multi/poly share beyond the platform.
//
// These three are built on Korg's "CommonProduct" layer (package KorgProtocolMessage.CommonProduct): one
// ProductService of 12 methods, one settings message (CommonProduct.Product: the set list in use, the panel's
// settings, the CC assignments) and one file root, /Korg/FileSystem. The opsix is older and has its own
// ProductService (Operator6) and file root; it does not use this file. Each product's own file (korg-modwave.mjs,
// korg-wavestate.mjs, korg-multipoly.mjs) passes what differs to commonProductProfile() below.
// Reference: docs/devices/korg-link-products.md.

/**
 * ProductService (CommonProduct) methods that only return data. From the .proto names and messages (the handlers
 * were not read); all five answered on the user's modwave (2.1.8).
 * GetAnimationValues is not here: its request carries a list of object paths nested one level down that the
 * bridge's size caps do not reach yet (it is the editor's meter poll; add it with a cap when a page needs it).
 */
export const PRODUCT_READS = Object.freeze(['GetMasterEQCoeffs', 'GetUserSampleBankMemory', 'GetPatchSequencerLaneStatus',
  'GetKaossPhysicsPosition', 'GetSelectedLayer']);
/**
 * Sent never, like ClientService.Quit: ProductService.Reboot restarts the instrument. The other methods that are not
 * reads (ShowPopupMessage, PreventActivity, SetKaossPhysicsPosition, SelectLayer, Randomize) are refused as
 * "not a read" like every other write.
 */
export const PRODUCT_NEVER = Object.freeze({ ProductService: ['Reboot'] });
/**
 * SoundLibraryService reads these firmwares add to the platform's: the category names of a data type. New in the
 * 2.2 generation: a modwave on 2.1.8 answers "no such method" (rpcz application error -3), which the page gets as an error.
 */
export const LIBRARY_READS = Object.freeze(['GetCategoryNames']);
/** SoundLibraryService reads of the sample collections (the products that play samples). */
export const SAMPLE_READS = Object.freeze(['GetCollectionMultiSampleList', 'GetSampleCollectionUuid', 'GetTotalWaveMotionDataSize']);
/** Where the unit's files are (FileSystemService.GetRootPath of these firmwares: /Korg/FileSystem). */
export const FILE_ROOT = '/Korg/FileSystem';
/** The platform's own objects at the root of the tree; the product adds one of its own (`roots.product`). */
export const PLATFORM_ROOTS = Object.freeze({
  performance: '|Current Performance',
  select: '|Current Performance|Select',
  object: '|Current Performance|Object',
  system: '|System Preferences',
  meters: '|Meters',
  output: '|Main Output',
  progress: '|Progress',
});

/**
 * A profile (the fields of korg-profiles.mjs) for a product of this layer.
 *   spec: {id, device, name, codes, models, checked, schema, samples (true: it plays sample collections), product
 *          (the path of its own settings object), servers (the unit's default server names, without the System ID),
 *          sounds ([data type, stored payload type or null, the unit's name for it, {raw: true} when the stored payload
          is not protobuf: the modwave's WaveTable frames, float32]), reads (the product's other
 *          reads, {service: [method]}), writes (korg-profiles.mjs; without it: no writes session)}
 */
export function commonProductProfile(spec) {
  const sounds = Object.freeze(spec.sounds.map(([type, payload, label, opt]) => Object.freeze({ type, payload, label, ...(opt?.raw ? { raw: true } : {}) })));
  const reads = {
    ProductService: [...PRODUCT_READS],
    SoundLibraryService: [...LIBRARY_READS, ...(spec.samples ? SAMPLE_READS : [])],
  };
  for (const [s, list] of Object.entries(spec.reads || {})) reads[s] = [...new Set([...(reads[s] || []), ...list])];
  return Object.freeze({
    id: spec.id,
    device: spec.device,
    name: spec.name,
    codes: Object.freeze([...spec.codes]),
    models: Object.freeze([...spec.models]),
    checked: Object.freeze([...(spec.checked || [])]),
    schema: spec.schema,
    reads: Object.freeze(reads),
    ...(spec.writes ? { writes: spec.writes } : {}),
    never: PRODUCT_NEVER,
    deniedPaths: Object.freeze([]),                    // the platform's update objects only (deniedOf adds them)
    bufferReads: Object.freeze(['|System Preferences']),
    fileRoots: Object.freeze([FILE_ROOT]),
    quiet: Object.freeze(['|Meters']),
    roots: Object.freeze({ ...PLATFORM_ROOTS, product: spec.product }),
    sounds,
    // the host names a unit with System ID n takes: its server name without spaces (the opsix: "Korg opsix 1" ->
    // Korgopsix1.local). Only System ID 1 is asked by default: each name is a lookup in the system's resolver.
    hosts: (ids = [1]) => spec.servers.flatMap((s) => ids.map((n) => ({ host: `${s.replace(/\s+/g, '')}${n}.local`, name: `${s} ${n}` }))),
  });
}
