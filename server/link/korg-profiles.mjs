// Korg USB link: what the bridge knows about each product.
//
// Korg's opsix, wavestate, modwave and multi/poly are built on one platform and serve the same rpcz services over
// their USB network function. What is common to all of them is here once (the calls that only read, the calls that
// are never sent, the platform's own objects next to the system updater); what differs comes from a profile: the
// product's message tables, its own service, the object paths that are off limits and where its files live.
//
// A unit whose product has no profile is still found and identified, but the bridge then sends it nothing except
// ClientService.IdentifyServer and Ping. To add a product: generate its tables from the descriptors in its own
// firmware (tools/korg/opsix_link_schema.py for the opsix, tools/korg/korg_link_schema.py for the others), check its
// calls on a unit, and add a profile to PROFILES below. Product-specific code lives in the product's own files
// (korg-<product>.mjs, korg-<product>-api.mjs; korg-common-product.mjs for what the modwave, wavestate and
// multi/poly share); this file and korg.mjs stay product-neutral.
// Reference: docs/devices/korg-opsix-link.md, section 15; docs/devices/korg-link-products.md.
import * as OPSIX_API from './korg-opsix-api.mjs';
import { MODWAVE } from './korg-modwave.mjs';
import { MULTIPOLY } from './korg-multipoly.mjs';
import { WAVESTATE } from './korg-wavestate.mjs';

/** What ClientService.IdentifyServer answers on this platform. A unit that answers otherwise is not listed. */
export const PLATFORM = Object.freeze({ api_name: 'Inspiration Development', api_version: 1 });

// ---------------------------------------------------------------------------------------------------------------
// common to every product
// ---------------------------------------------------------------------------------------------------------------

/**
 * The platform's calls that return data and change nothing on the unit. Nothing else is sent in this stage.
 * (A product's own service adds its reads in its profile.)
 */
export const COMMON_READS = Object.freeze({
  ClientService: ['IdentifyServer', 'Ping'],
  FileSystemService: ['GetExternalRootPath', 'GetRootPath', 'GetFileList', 'ReadFile', 'GetAvailableUserStorageSpace',
    'GetFolderSize', 'GetFileSize'],
  ObjectService: ['GetID', 'GetName', 'IsEnabled', 'GetFullPath', 'GetDigest', 'GetMultipleDigests', 'GetDeepDigest',
    'GetNumChildren', 'GetChildObject', 'HasDynamicChildren', 'CanCreateChildObject', 'CanCreateType', 'HasValue',
    'GetParameterDescriptor', 'GetValue', 'WriteToBuffer', 'HasDefaultSettings', 'DebugString',
    'CollectModulationTargets', 'GetModulatedValuesAndSources'],
  ParameterDescriptorService: ['GetDigest', 'GetMultipleDigests', 'IsValidValue', 'GetValidValues', 'ClipValue',
    'ConvertValueToText', 'ConvertTextToValue', 'IsAssociatedLeafObject', 'GetModulationSourceObject', 'GetValueGroup',
    'ConvertValueToStorage', 'ConvertValueFromStorage'],
  SoundLibraryService: ['CountResults', 'ReadRecords', 'GetIndexOfRowID', 'GetRowIDOfIndex', 'GetRowIDVectorOfIndex',
    'GetRowIdsForUuids', 'GetStorageSize', 'ReadRecord', 'ReadMultipleRecords', 'GetExampleRecord',
    'GetUniqueStringValues', 'GetIdsMatchingDataTypes', 'GetCollectionNames', 'GetAllSampleCollectionInfo',
    'GetInstruments', 'ExportToBuffer'],
  UndoService: ['GetStatus'],
  LicenseManagerService: ['ListAllFeatures', 'GetFeatureInfo'],
  EventService: [],
});

/**
 * Never sent, whatever the session, the product or the stage: the system updater, raw file writes and deletes on
 * the unit, the hardware calibration, stopping the unit's program, dropping or rebuilding the sound database, the
 * calls that unload the program in use, and everything that installs or authorizes licences.
 */
export const NEVER = Object.freeze({
  FileSystemService: ['StartSystemUpdate', 'WriteFile', 'DeleteFile', 'SetCalibrationData'],
  ClientService: ['Quit'],
  SoundLibraryService: ['RebuildDatabase', 'DeleteAllSoundsForType', 'UpdateProgramInPerformance',
    'PerformSoundConversionTasks', 'GenerateReport'],
  LicenseManagerService: ['InstallFeature', 'UninstallFeature', 'AuthorizeFeature', 'DeauthorizeFeature',
    'StartAuthorizationSession', 'EndAuthorizationSession', 'VerifySessionIdChallenge', 'StartInstallationSession',
    'EndInstallationSession'],
});

/**
 * The Sound Librarian's own writes (section 8.5): sent only by the bridge's write steps (korg-writes.mjs), in a
 * session opened with {writes: true}, after a full backup, by exact object path. Never through the raw call.
 */
export const LIBRARIAN_WRITES = Object.freeze({
  ClientService: ['Add', 'Remove', 'SetDateTime'],
  SoundLibraryService: ['ImportFromBuffer'],
  ObjectService: ['ReadFromBuffer', 'CopyFromDatabase', 'SetValue'],
});

/**
 * The platform's objects that belong to the system updater and to the developers' settings. No call that names
 * one of them, or anything below one, is sent: not even a read. Every profile has these; it may add its own.
 */
export const UPDATE_OBJECTS = Object.freeze([
  '|System Preferences|Software Update Source Path',
  '|System Preferences|Trigger Software Update',
  '|System Preferences|Software Update Response',
  '|System Preferences|Debug Settings',
]);

// The tables every unit of the platform is first spoken to with, before its product is known: the rpcz headers,
// IdentifyServer, Ping and the two notifications that keep a connection alive. They are taken from the opsix's
// tables (the only generated ones so far); the librarian's connect sequence relies on the same messages.
const pick = (names) => Object.fromEntries(names.map((n) => {
  if (!OPSIX_API.MESSAGES[n]) throw new Error('korg-profiles: no message ' + n);
  return [n, OPSIX_API.MESSAGES[n]];
}));
export const CORE = Object.freeze({
  SERVICES: {
    ClientService: {
      full: OPSIX_API.SERVICES.ClientService.full,
      file: OPSIX_API.SERVICES.ClientService.file,
      methods: OPSIX_API.SERVICES.ClientService.methods.filter((m) => m[0] === 'IdentifyServer' || m[0] === 'Ping'),
    },
  },
  MESSAGES: {
    ...pick(['rpcz.rpc_request_header', 'rpcz.rpc_response_header', 'ClientIdentifyServerRequest',
      'ClientIdentifyServerResponse', 'ClientPingRequest', 'ClientPingResponse', 'ServerQuitting', 'ServerPing']),
    ServerPublishMessage: OPSIX_API.MESSAGES.ServerPublishMessage.filter((r) => ['object_id', 'server_quitting', 'server_ping'].includes(r[1])),
  },
  ENUMS: {
    QueryResult: OPSIX_API.ENUMS.QueryResult,
    'rpcz.rpc_response_header.status_code': OPSIX_API.ENUMS['rpcz.rpc_response_header.status_code'],
  },
});
/** All a unit without a profile is ever sent. */
export const CORE_READS = Object.freeze({ ClientService: ['IdentifyServer', 'Ping'] });

// ---------------------------------------------------------------------------------------------------------------
// the products
// ---------------------------------------------------------------------------------------------------------------

/**
 * One profile per product:
 *   id            the profile's name in the bridge's answers
 *   device        the editor it belongs to (js/devices/defs/<device>.js)
 *   name          the product's name
 *   codes         ClientService.IdentifyServer product_name_code values of this product
 *   checked       firmware versions the calls were checked on (another version is still served; the page is told)
 *   schema        {SERVICES, MESSAGES, ENUMS} generated from the descriptors in this product's own firmware
 *   models        IdentifyServer product_model_name values of this product (the variants sharing its firmware)
 *   reads         the read-only calls of the product's own service, added to COMMON_READS
 *   never         calls of the product's own services that are never sent, added to NEVER
 *   deniedPaths   object paths (and everything below) that no call may name; UPDATE_OBJECTS always apply as well
 *   bufferReads   the one exception to the rule that a deep read is refused on a parent of a denied object:
 *                 ObjectService.WriteToBuffer on these paths (the Sound Librarian's own "Receive Global Settings")
 *   fileRoots     FileSystemService paths must lie in one of these folders of the unit
 *   quiet         object trees whose notifications an events stream leaves out unless asked (meters: several a second)
 *   hosts(ids)    host names the operating system's resolver may know when no mDNS answer came, [{host, name}]
 *   roots         {performance, select, object, system, product, ...}: the object paths a page starts from
 *   sounds        [{type, payload, label}]: the SoundDatabase data types its library keeps, the stored container's
 *                 first payload type (null: listed only) and the unit's name for them
 *   writes        what the write steps need (korg-writes.mjs); a product without it gets no writes session:
 *     slots, slotUuid(n), slotOf(uuid)   the program slots (1..slots) and their uuids (slotOf: 0 for any other)
 *     program     {payloads, info, maxBytes}: a stored program's container (FileInfo payload types in order)
 *     paths       {select, object, favourites, favouriteSlot, gadget}: the objects of the librarian's sequences
 *     backup      the settings blocks (WriteToBuffer) a writes session must read before it writes
 *     favourites  {items, itemField, uuidField}: the favourites block (a SoundList of slot uuids)
 *     global      [{path, set}]: the settings blocks, in the librarian's order, and the field numbers a page may set
 *                 (every other field stays the unit's: names, the selected program, the network, the USB mode...)
 */
// opsix program slots: "Korg" 00 00 00 00 00 05 00 00, then the slot - 1 as u32 little-endian (section 6)
const OPSIX_UUID_HEAD = Buffer.from('4b6f72670000000000050000', 'hex');
const opsixSlotUuid = (n) => { const b = Buffer.alloc(16); OPSIX_UUID_HEAD.copy(b); b.writeUInt32LE(n - 1, 12); return b; };
const opsixSlotOf = (u) => {
  const b = Buffer.isBuffer(u) ? u : Buffer.from(u || []);
  if (b.length !== 16 || !b.subarray(0, 12).equals(OPSIX_UUID_HEAD)) return 0;
  const n = b.readUInt32LE(12) + 1;
  return n >= 1 && n <= 500 ? n : 0;
};

export const PROFILES = Object.freeze([
  Object.freeze({
    id: 'opsix',
    device: 'korg-opsix',
    name: 'opsix',
    codes: ['x18101'],
    checked: ['3.1.2'],
    schema: OPSIX_API,
    reads: { ProductService: ['GetEffectType', 'GetVirtualPatch', 'GetMotionDestination'] },
    deniedPaths: UPDATE_OBJECTS,
    bufferReads: ['|System Preferences'],
    fileRoots: ['/Korg/Operator6/FileSystem'],
    quiet: ['|Meters'],
    hosts: (ids = [1, 2, 3, 4, 5, 6, 7, 8]) => ids.map((n) => ({ host: `Korgopsix${n}.local`, name: `Korg opsix ${n}` })),
    writes: Object.freeze({
      slots: 500,
      slotUuid: opsixSlotUuid,
      slotOf: opsixSlotOf,
      program: Object.freeze({ payloads: ['Performance', 'ObjectInfo'], info: 'ObjectInfo', maxBytes: 262144 }),
      paths: Object.freeze({ select: '|Current Performance|Select', object: '|Current Performance|Object', favourites: '|Operator6|Set List',
        favouriteSlot: '|Operator6|Set List Slot', gadget: '|System Preferences|USB Gadget Mode' }),
      backup: ['|Operator6|Set List', '|System Preferences', '|Operator6'],
      favourites: Object.freeze({ items: 64, itemField: 4, uuidField: 1 }),
      // SystemPreferences: not 1 debug settings, 4 last selected program, 5 server name, 20 preload collection,
      // 21 ad-hoc SSID, 22 network node, 24 USB gadget mode, 28 CMT id. Operator6Storage: not 1 the favourites
      // (sent on their own), 2 the favourite in use.
      global: [
        Object.freeze({ path: '|System Preferences', set: [2, 3, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 18, 19, 23, 25, 26, 27, 101, 102, 103, 104, 105, 106, 107] }),
        Object.freeze({ path: '|Operator6', set: [4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21] }),
      ],
    }),
  }),

  // The CommonProduct generation (korg-common-product.mjs): reads only, no writes session yet. Each was built from
  // its own update package and has not been checked on a unit (`checked` is empty: the page is told).
  MODWAVE,
  WAVESTATE,
  MULTIPOLY,
]);

export const profileOf = (identity) => PROFILES.find((p) => p.codes.includes(identity?.product_name_code)) || null;
export const profileById = (id) => PROFILES.find((p) => p.id === id) || null;

/** The calls that may be sent to a unit of this profile (null: a product without a profile). */
export function readsOf(profile) {
  if (!profile) return CORE_READS;
  const out = {};
  for (const [s, list] of Object.entries(COMMON_READS)) out[s] = [...list];
  for (const [s, list] of Object.entries(profile.reads || {})) out[s] = [...(out[s] || []), ...list];
  return out;
}
export const schemaOf = (profile) => (profile ? profile.schema : CORE);
/** The calls never sent to a unit of this profile: NEVER, and the profile's own (its ProductService.Reboot...). */
export function neverOf(profile) {
  const out = {};
  for (const [s, list] of Object.entries(NEVER)) out[s] = [...list];
  for (const [s, list] of Object.entries(profile?.never || {})) out[s] = [...new Set([...(out[s] || []), ...list])];
  return out;
}
/** The denied object paths of a profile: the platform's update objects, and the profile's own. */
export const deniedOf = (profile) => [...new Set([...UPDATE_OBJECTS, ...(profile?.deniedPaths || [])])];
/** Host names for the resolver fallback, from every profile. */
export const resolverHosts = () => PROFILES.flatMap((p) => (p.hosts ? p.hosts() : []));
export const platformOk = (identity) => !!identity && identity.api_name === PLATFORM.api_name && identity.api_version === PLATFORM.api_version;
