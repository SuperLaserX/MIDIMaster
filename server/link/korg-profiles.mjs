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

/**
 * Live editing (korg-live.mjs): objects no live edit may set, on every product, whatever its profile says. Patterns
 * as in liveOf's refused: `*` one name, `**` any names. The type of a track and of a patch switch a whole engine:
 * on the opsix (3.1.2) the link server stopped answering when the patch's type was set Off over the link, until the
 * unit was switched off and on [unit, row 68e, 2026-12-16].
 */
export const LIVE_REFUSED = Object.freeze([
  '|Current Performance|Object|Tracks|*|Type',
  '|Current Performance|Object|Tracks|*|Object|Program|Patches|*|Type',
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
 *   sounds        [{type, payload, label, raw}]: the SoundDatabase data types its library keeps, the stored container's
 *                 first payload type (null: listed only) and the unit's name for them
 *   writes        what the write steps need (korg-writes.mjs); a product without it gets no writes session.
 *                 mode 'slots' (the default, the opsix: fixed program slots) or 'rows' (a database of sounds by
 *                 uuid and row: the modwave); calls: the product's own librarian writes on top of LIBRARIAN_WRITES.
 *   (slots)
 *     slots, slotUuid(n), slotOf(uuid)   the program slots (1..slots) and their uuids (slotOf: 0 for any other)
 *     program     {payloads, info, maxBytes}: a stored program's container (FileInfo payload types in order)
 *     paths       {select, object, favourites, favouriteSlot, gadget}: the objects of the librarian's sequences
 *     backup      the settings blocks (WriteToBuffer) a writes session must read before it writes
 *     favourites  {items, itemField, uuidField}: the favourites block (a SoundList of slot uuids)
 *     global      [{path, set}]: the settings blocks, in the librarian's order, and the field numbers a page may set
 *                 (every other field stays the unit's: names, the selected program, the network, the USB mode...)
 *     saveSettings  true: after the favourites and global steps the bridge asks the unit to write its settings files
 *                 (FileSystemService.WriteGlobalSettings, which must then be in calls); never after an edit
 *   (rows)
 *     rows        the data types the backup must hold every row of (each listed alone with GetIdsMatchingDataTypes)
 *     backupCalls [[service, method]]: other reads the backup needs (the calibration), observed like the rest
 *     sound       {maxBytes}: a stored sound for ImportFromBuffer (the sound's message and its ObjectInfo)
 *     edit        {maxBytes}: the edit buffer's block
 *     paths       {select, object, liveEdit (SetValue may name any object below it), setList, setListSlot}
 *     select      [{type, path, letGo}]: the "Select On Synth" object of a data type (letGo: set to -1 first)
 *     setList     {items, name, item(i)}: the set list in use, edited child by child (item(i): the path of item i)
 *     param       {change}: the change type of a live parameter edit
 *     metadata    {field: {column, chars, list, most}}: the ObjectInfo fields UpdateMetadata may set
 *     global      as above; a `set` entry may be a path of field numbers ([1, 11]: field 11 inside field 1), and
 *                 `locked` [{at, name, reason}] names settings no page may switch On (Memory Protect)
 *   live          live editing of the edit buffer (korg-live.mjs; a session opened with {live: true}). Without it a
 *                 product whose writes name paths.liveEdit edits live with the defaults below (liveOf).
 *     root        the edit buffer's object: live edits set objects strictly below it, nothing else
 *     change      the SetValue change type (default OBJECT_CHANGED_BY_USER_ACTION: as a knob on the panel)
 *     refused     path patterns no live edit sets (`*` one name, `**` any names), on top of LIVE_REFUSED
 *     quiet       path patterns whose notifications a live session's events leave out unless meters=1 (LEDs,
 *                 meters, the running step)
 *     rebuild     path patterns of values that rebuild their parent's subtree (type selectors): a set answers
 *                 rebuilt: <the parent's path>, and the page reads that subtree again
 *     edit        {maxBytes, tries}: a whole edit buffer (ReadFromBuffer), tried again until it reads back alike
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
      // the settings files written after favourites and settings [unit, OS 3.1.2, row 68e: tried once, 2026-12-16]:
      // the unit keeps sent blocks in memory until a clean power-off otherwise (docs/devices/korg-opsix-link.md section 16)
      calls: Object.freeze({ FileSystemService: ['WriteGlobalSettings'] }),
      saveSettings: true,
    }),
    // live editing [unit, OS 3.1.2, row 68e]: docs/devices/korg-opsix-link.md, section 17
    live: Object.freeze({
      root: '|Current Performance|Object',
      change: 'OBJECT_CHANGED_BY_USER_ACTION',
      // the modulation matrix's selectors hold object ids of this session's tree; the platform's type lists (51
      // effects with Off, 34 filters, 12 modulator and 8 processor types) hold more than the opsix offers, and its
      // own type change also sets the panel state and the macros: the page sends a whole buffer for these. The other
      // type selectors (modulators, arpeggiator, sequencer, vector EG lanes) rebuild their subtree on the unit: also
      // a whole buffer, so no set ever switches an engine
      refused: Object.freeze(['|Current Performance|Object|**|Modulation Matrix|*|Modulation Target',
        '|Current Performance|Object|**|Modulation Matrix|*|Modulation', '|Current Performance|Object|**|Modulation Matrix|*|Modulation|Source',
        '|Current Performance|Object|**|Effect Rack|Insert Effects|*|Type', '|Current Performance|Object|**|Voice|Filter|Type',
        '|Current Performance|Object|**|Modulators|*|Type', '|Current Performance|Object|**|Processors|*|Type',
        '|Current Performance|Object|**|Arpeggiator|Type', '|Current Performance|Object|**|Sequencer|Type',
        '|Current Performance|Object|**|Value Lanes|*|Type']),
      // read-only values that move by themselves while the unit plays
      quiet: Object.freeze(['|Current Performance|Object|**|I/O Meters|*', '|Current Performance|Object|**|Delay Line Usage',
        '|Current Performance|Object|**|Gate Led', '|Current Performance|Object|**|Sequencer|Object|Current Step',
        '|Current Performance|Object|**|Sequencer|Object|Key Trigger Active', '|Current Performance|Object|**|Sequencer|Object|Motion Start|*',
        '|Current Performance|Object|**|Sequencer|Object|Motion Current Step|*']),
      rebuild: Object.freeze([]),
      edit: Object.freeze({ maxBytes: 262144, tries: 3 }),
    }),
  }),

  // The CommonProduct generation (korg-common-product.mjs), each built from its own update package. The modwave was
  // checked on the user's unit and takes writes (mode 'rows'); the wavestate and multi/poly are reads only and were
  // checked on no unit (`checked` is empty: the page is told).
  MODWAVE,
  WAVESTATE,
  MULTIPOLY,
]);

/** The profile of an identified unit (list: the bridge's profiles; tests may pass their own). */
export const profileOf = (identity, list = PROFILES) => list.find((p) => p.codes.includes(identity?.product_name_code)) || null;
export const profileById = (id) => PROFILES.find((p) => p.id === id) || null;

/** The writes a writes session of this profile may send: the librarian's, and the product's own (writes.calls). */
export function writesOf(profile) {
  const out = {};
  for (const [s, list] of Object.entries(LIBRARIAN_WRITES)) out[s] = [...list];
  for (const [s, list] of Object.entries(profile?.writes?.calls || {})) out[s] = [...new Set([...(out[s] || []), ...list])];
  return out;
}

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
/** Whether an object path matches a pattern (names between '|'; `*` one name, `**` any names; case ignored). */
export function matchPath(pattern, path) {
  const p = String(pattern).toLowerCase().split('|'), s = String(path).toLowerCase().split('|');
  const at = (i, j) => {
    if (i === p.length) return j === s.length;
    if (p[i] === '**') { for (let k = j; k <= s.length; k++) if (at(i + 1, k)) return true; return false; }
    return j < s.length && (p[i] === '*' ? s[j] !== '' : p[i] === s[j]) && at(i + 1, j + 1);
  };
  return at(0, 0);
}
const LIVE_DEFAULTS = Object.freeze({ change: 'OBJECT_CHANGED_BY_USER_ACTION', quiet: [], rebuild: [], tries: 3, maxBytes: 262144 });
/**
 * A product's live editing ({root, change, refused, quiet, rebuild, edit: {maxBytes, tries}}), or null: its `live`,
 * else derived from writes.paths.liveEdit and writes.param. LIVE_REFUSED is always part of refused.
 */
export function liveOf(profile) {
  const l = profile?.live, w = profile?.writes;
  const root = l?.root ?? w?.paths?.liveEdit;
  if (typeof root !== 'string') return null;
  return {
    root,
    change: l?.change ?? w?.param?.change ?? LIVE_DEFAULTS.change,
    refused: [...LIVE_REFUSED, ...(l?.refused || [])],
    quiet: [...(l?.quiet || LIVE_DEFAULTS.quiet)],
    rebuild: [...(l?.rebuild || LIVE_DEFAULTS.rebuild)],
    edit: { maxBytes: l?.edit?.maxBytes ?? w?.edit?.maxBytes ?? w?.program?.maxBytes ?? LIVE_DEFAULTS.maxBytes, tries: l?.edit?.tries ?? LIVE_DEFAULTS.tries },
  };
}
/**
 * Why a live edit may not set this object ({reason, why}), or null: it must lie strictly below the live root, not
 * be one of the refused patterns, and not be a denied object (the system updater's).
 */
export function liveRefusal(profile, path) {
  const l = liveOf(profile);
  if (!l) return { reason: 'no-live', why: `${profile?.name || 'this product'} is not edited live by this bridge` };
  if (typeof path !== 'string' || !path.startsWith('|') || path.length > 512 || /[\u0000-\u001f\u007f]/.test(path) || path.slice(1).split('|').some((x) => !x || x !== x.trim())) {
    return { reason: 'bad-path', why: 'an object path looks like |Name|Name' };
  }
  const k = path.toLowerCase();
  if (!k.startsWith(l.root.toLowerCase() + '|')) return { reason: 'path', why: `only an object below ${l.root} is edited live` };
  if (deniedOf(profile).some((d) => k === d.toLowerCase() || k.startsWith(d.toLowerCase() + '|'))) return { reason: 'denied-path', why: `${path} belongs to the system updater or debug settings` };
  const hit = l.refused.find((p) => matchPath(p, path));
  if (hit) return { reason: 'live-refused', why: `${path} is not edited live (${hit})` };
  return null;
}
/** Host names for the resolver fallback, from every profile. */
export const resolverHosts = () => PROFILES.flatMap((p) => (p.hosts ? p.hosts() : []));
export const platformOk = (identity) => !!identity && identity.api_name === PLATFORM.api_name && identity.api_version === PLATFORM.api_version;
