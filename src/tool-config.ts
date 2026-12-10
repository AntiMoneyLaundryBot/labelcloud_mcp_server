/**
 * Tool configuration mapping OpenAPI operationIds to MCP tool definitions.
 *
 * Only operations with `include: true` will be exposed as MCP tools.
 * Tool names and descriptions can be customized here.
 */

export interface ToolConfig {
  operationId: string;
  name: string;
  description: string;
  include: boolean;
  /**
   * Fixed query/body param values merged into every call of this tool, hidden
   * from the exposed input schema (the caller cannot see or override them).
   * Keyed by the underlying OpenAPI parameter/body-property name.
   */
  presetArgs?: Record<string, unknown>;
  /**
   * Exposed input property name -> underlying OpenAPI parameter/body-property
   * name. Lets several tools share one operationId while presenting a
   * simplified, renamed input schema (e.g. a singular `network` exposed over
   * an underlying `blockchains` array param).
   */
  argAliases?: Record<string, string>;
  /**
   * Underlying OpenAPI parameter/body-property names to exclude entirely from
   * the exposed input schema (not settable by the caller, and not preset).
   */
  omitArgs?: string[];
}

/** Binding naming note (spec `SPEC-2026-09-18-labelcloud-mcp-auto-tracing-tools`):
 * the feature is LabelSniffer = auto-tracer = auto-label-propagation. Every
 * tool description touching it must contain all three strings verbatim. */
const LABEL_SNIFFER_NAMING =
  "LabelSniffer (a.k.a. auto-tracer, a.k.a. auto-label-propagation)";

/** #622 D9: the per-incident Trace sniffing threshold (create_incident / update_incident). Must carry
 * LABEL_SNIFFER_NAMING, the range, the null/omit semantics and the LabelSniffer behaviour. */
const TRACE_SNIFFING_THRESHOLD_NOTE =
  "**Trace sniffing threshold (`traceSniffingThresholdUsd`):** optional JSON number (not a string), 1 to 1,000,000 inclusive, at most 2 decimals; outside the range, a string or more decimals gives API error 400. " +
  "It is the minimum USD value an outflow must carry for " +
  LABEL_SNIFFER_NAMING +
  " to label its receiver, and it replaces the global dust floor for outflows linked to this incident. Empty (null) = the global default, currently 1000 USD. " +
  "An outflow is linked when its sender, or an address traced from the incident's addresses (the sender's root origin), is a member of the incident. An outflow exactly equal to the threshold is followed. " +
  "If several incidents apply, the lowest threshold set wins; incidents without a threshold do not take part, so a threshold above 1000 raises the floor. " +
  "Only ACTIVE incidents count; deleted ones are ignored. It applies to private incidents of your organisation too. " +
  "A change is normally picked up within 10 minutes without a restart; earlier skipped outflows are not re-checked. If Label Cloud cannot be read, the last values stay in force. " +
  "Set it lower to catch smaller outflows, or higher to ignore more dust; a lower threshold on another linked incident still wins.";

/** One-line note for the read tools. */
const TRACE_SNIFFING_THRESHOLD_READ_NOTE =
  "The incident object always includes `traceSniffingThresholdUsd` (number or null).";

export const toolConfigs: ToolConfig[] = [
  // === Address Blacklist Operations ===
  {
    operationId: "ApiAddressBlacklistController_create",
    name: "create_address",
    description:
      "Add a blockchain address (e.g., '0x...' for Ethereum, 'T...' for Tron) to the Label Cloud, or upsert an existing one. Optional entityId must be a UUID from search_entities, not an entity name. " +
      "THIS IS A FULL UPSERT: every call replaces the whole record. To flip ONLY the enableSniffer flag (" +
      LABEL_SNIFFER_NAMING +
      ") on an address that already exists, use set_auto_tracing instead - it reads the record back and preserves every other field for you. To change any other single field on an existing address, you MUST first call search_addresses on it with fields including entityId, description, type, subType, reference, enableSniffer, originAddress, previousAddress, txHash, txBlockchain, txTimestamp, then resend this call with every one of those values carried over unchanged plus only your intended change. " +
      "Never omit entityId on an existing address that has one: an omitted/absent entityId is written as a literal null, which detaches the address from its entity and forces the address to become publicly visible in the public blacklist. `type` is required and effectively controls severity on the fast path - never guess it; always use the exact value read back from search_addresses, not a paraphrase.",
    include: true,
  },
  {
    // Not a real OpenAPI operation - this composite is hand-written in
    // src/set-auto-tracing.ts (see index.ts's dispatch on toolName). The
    // operationId here never matches a path in docs/blacklist-api-endpoints.json,
    // so generateToolsFromSpec's spec-driven loop never picks it up; this entry
    // only supplies its name/description as the single source of truth.
    operationId: "Composite_setAutoTracing",
    name: "set_auto_tracing",
    description:
      "Enable or disable " +
      LABEL_SNIFFER_NAMING +
      " on ONE existing blockchain address by flipping its enableSniffer flag, without a full-record upsert. Reads the address back first (every writable field, ACTIVE status only) and refuses if it does not exist or is DELETED - this tool never creates a row and never reactivates a DELETED one. Writes back the exact same record with only enableSniffer changed: entityId, type, subType, description, reference and isPublicInfo are preserved verbatim, and the provenance fields (originAddress, previousAddress, txHash, txBlockchain, txTimestamp) are left completely untouched. Returns {before, after} snapshots of the address. Use this instead of create_address to flip the flag.",
    include: true,
  },
  {
    operationId: "ApiAddressBlacklistController_search",
    name: "search_addresses",
    description:
      "Search for a specific blockchain address by its hash (e.g., '0x...' or 'T...'). Cannot search by entity name - use search_entities for that. " +
      "Pass fields (e.g. enableSniffer, originAddress, previousAddress, txHash, txBlockchain, txTimestamp, publicInfo, organization, entityId, description, type, subType, reference) to read back the full record - required before using create_address to upsert any other field on an existing address, since that call is a full-record write. " +
      "To read just the " +
      LABEL_SNIFFER_NAMING +
      " flag and its provenance, use get_auto_tracer_data instead. To flip the flag alone, use set_auto_tracing instead. " +
      "The response always carries a top-level `tags` array of `{network, tag}` beside publicBlacklist/privateBlacklist. It covers all networks, or only the `blockchains` you pass. It is empty when the address has no tags or is not visible to your key. It is returned whatever `fields` you pass, and also for an address that has tags but no labels (empty lists plus tags). " +
      "Tag lookup is case-sensitive on the address: send the address in the exact letter case you tagged it with, and pass only non-EVM networks in `blockchains` (any EVM network there makes the lookup lowercase the address). " +
      "An `incident.*` tag shows only when your key can see both the address and the incident. The tag of a DELETED incident shows only to the incident's owner org and to global read keys. If the incident lookup fails the call returns a 5xx error, never the tag. To list the incidents an address is tagged with (full incident objects), use get_address_incidents. " +
      "Add or remove tags with add_address_tag / remove_address_tag.",
    include: true,
  },
  {
    operationId: "ApiAddressBlacklistController_search",
    name: "get_auto_tracer_data",
    description:
      "Read " +
      LABEL_SNIFFER_NAMING +
      " data for one address: the enableSniffer flag plus its five provenance fields (originAddress, previousAddress, txHash, txBlockchain, txTimestamp) - without naming any `fields` yourself. Input is just address and an optional network. Its response also carries the address's top-level `tags` array, as search_addresses returns it, limited to `network` when you pass one. Use search_addresses instead if you need other fields such as description, type, subType, reference or entityId.",
    include: true,
    presetArgs: {
      fields: [
        "enableSniffer",
        "originAddress",
        "previousAddress",
        "txHash",
        "txBlockchain",
        "txTimestamp",
      ],
      statuses: ["ACTIVE"],
    },
    argAliases: {
      network: "blockchains",
    },
    omitArgs: ["fields", "entityId"],
  },
  {
    operationId: "ApiAddressBlacklistController_destroy",
    name: "delete_address",
    description: "Remove an address from the AMLBot Label Cloud",
    include: true,
  },
  {
    operationId: "TagsController_add",
    name: "add_address_tag",
    description:
      "Add ONE tag to a blockchain address on one network in the Label Cloud (e.g. `geo.uk.london`, `deposit.binance`). A tag is an extra fact about the address, separate from its label type, and an address can carry many.\n\n" +
      "**Tag format:** the tag must match `^[a-z0-9_]+(\\.[a-z0-9_]+)*$` and be 1-128 characters long: lowercase letters, digits and underscores, with dots separating namespaces (`<namespace>.<value>[.<value>…]`). Anything else, including uppercase or spaces, is rejected with API error 400 and is never converted, so send the tag already lowercase. The one exception is a `.` or `..` piece (e.g. `..` or `a/..`), which is rejected locally with `Invalid path parameter` before any request is sent.\n\n" +
      "**No edit:** to change a tag, remove the old one with remove_address_tag, then add the new one. Adding a tag the address already has changes nothing and returns `added:false`.\n\n" +
      "**Network:** `network` is required. EVM addresses are stored lowercased under network `evm_eoa`, so all EVM chains share one tag set. The response echoes the stored address and network.\n\n" +
      "**Privacy:** tags follow the address's privacy. You can tag an address only if its labels are visible to your key, or if it has no labels at all. Otherwise you get API error 404.\n\n" +
      "**Reserved `incident` namespace:** a tag that starts with `incident.` is accepted only if an ACTIVE incident with exactly that tag exists and is visible to your key (see create_incident, search_incidents, get_incident_by_tag). Otherwise you get API error 404, indistinguishable from the hidden-address 404. Never compose an incident tag by hand: copy the `tag` of the incident.\n\n" +
      "**Labels are separate:** tags never change the address's label, and create_address and set_auto_tracing never read, send or clear tags. Read tags back with search_addresses, in its top-level `tags` array.",
    include: true,
  },
  {
    operationId: "TagsController_remove",
    name: "remove_address_tag",
    description:
      "PERMANENTLY remove ONE tag from a blockchain address on one network. This is a hard delete: the tag disappears from every read, and only the audit log keeps a record. There is no undo other than adding it again with add_address_tag. There is also no edit: to change a tag, remove the old one and add the new one.\n\n" +
      "The address, network and tag rules are the same as add_address_tag: the tag must match `^[a-z0-9_]+(\\.[a-z0-9_]+)*$`, be 1-128 characters and be lowercase; EVM addresses are matched lowercased under `evm_eoa`.\n\n" +
      "**On success** the tool returns `null`.\n\n" +
      "**API error 404** means one of three things, deliberately indistinguishable because tags follow the address's privacy: the tag is not on the address, the address is not visible to your key, or the tag is an `incident.*` tag of an incident your key cannot see. One exception: the tag of a DELETED incident stays on its addresses and can still be removed by the incident's owner org or by a `write_address_global` key.\n\n" +
      "**Labels are untouched:** this never removes or changes the address's label. Use delete_address for that.",
    include: true,
  },
  {
    operationId: "ApiAddressBlacklistController_searchByEntity",
    name: "get_entity_addresses",
    description:
      "Get all blockchain addresses associated with an entity. Requires entityId (UUID from search_entities), not the entity name.",
    include: true,
  },
  {
    operationId: "ApiAddressBlacklistController_paginateByEntity",
    name: "paginate_entity_addresses",
    description: "Get paginated addresses associated with an entity",
    include: false, // Not currently exposed
  },
  {
    operationId: "ApiAddressBlacklistController_findByOrigin",
    name: "get_addresses_by_origin",
    description:
      "Every address a red label propagated to from an origin address, as a complete edge list - every row where originAddress matches, ordered txTimestamp ASC then address ASC. Each edge carries address, previousAddress, txHash, txBlockchain, txTimestamp. Org-blind: returns edges across all organizations, not just the caller's own. limit defaults to 10000 (max 10000), offset defaults to 0; offset is applied after an exhaustive, service-side sort of the whole partition, so cost scales with partition size, not with offset. Part of " +
      LABEL_SNIFFER_NAMING +
      ".",
    include: true,
  },
  {
    operationId: "ApiAddressBlacklistController_findByPrevious",
    name: "get_addresses_by_previous",
    description:
      "The direct children of one address in a propagation tree (branch isolation) - only the edges whose previousAddress matches, not the whole subtree beneath it. Same five-field edge shape, ordering, limit/offset defaults, and org-blind scope as get_addresses_by_origin. Part of " +
      LABEL_SNIFFER_NAMING +
      ".",
    include: true,
  },

  // === Entity Operations ===
  {
    operationId: "ApiEntityController_create",
    name: "create_entity",
    description:
      "Create a new entity in the AMLBot Label Cloud. Returns the created entity including its 'id' (UUID) for use in other operations.",
    include: true,
  },
  {
    operationId: "ApiEntityController_search",
    name: "search_entities",
    description:
      "Search for entities by name. Returns entity details including the 'id' field (UUID) needed for other entity operations like get_entity_addresses.",
    include: true,
  },
  {
    operationId: "ApiEntityController_show",
    name: "get_entity",
    description:
      "Get entity details by UUID. Use search_entities first to find the entityId if you only have the name.",
    include: true,
  },
  {
    operationId: "ApiEntityController_destroy",
    name: "delete_entity",
    description:
      "Delete an entity by UUID. Use search_entities first to find the entityId if you only have the name.",
    include: true,
  },

  // === Incident Operations ===
  {
    operationId: "IncidentsController_create",
    name: "create_incident",
    description:
      "Create an incident: a named event (e.g. a hack) whose tag can be put on many addresses with add_address_tag. Required: `name` and `incidentDate` (YYYY-MM-DD). Optional: `isPublicInfo` (default false), `description`, `reference`, `tag`, `traceSniffingThresholdUsd`. Returns the incident including its `id` (UUID; pass it as `incidentId` to get_incident / update_incident / delete_incident / get_incident_addresses) and its `tag`.\n\n" +
      "**Tag:** omit `tag` to have it generated as `incident.<slug>.<yyyymmdd>`. An explicit `tag` must match `^[a-z0-9_]+(\\.[a-z0-9_]+)*$`, be at most 128 characters, and its date part must equal `incidentDate` written as yyyymmdd; otherwise API error 400 and nothing is stored. The tag is immutable (settable on create only) and is never reused: a duplicate, including the tag of a DELETED incident, gives API error 409.\n\n" +
      "**Public vs private:** `isPublicInfo: true` needs a `write_address_global` key (otherwise API error 403). A private incident is visible to your organization only. Unknown fields give API error 400.\n\n" +
      "**Membership:** to put an address on the incident, call add_address_tag with the incident's exact `tag`. Incident tags are copied by " +
      LABEL_SNIFFER_NAMING +
      " onto the addresses it labels. " +
      "LabelSniffer carries only public incidents and private incidents owned by the org `amlbot`.\n\n" +
      TRACE_SNIFFING_THRESHOLD_NOTE +
      " On create, omit it or pass null for empty.",
    include: true,
  },
  {
    operationId: "IncidentsController_show",
    name: "get_incident",
    description:
      "Get one incident by `incidentId`, its UUID (the `id` returned by create_incident, search_incidents or get_incident_by_tag). Returns {id, name, tag, organization, isPublicInfo, description, incidentDate, reference, status, createdAt, updatedAt, createdBy, traceSniffingThresholdUsd}. " + TRACE_SNIFFING_THRESHOLD_READ_NOTE + " API error 404 when it does not exist or is not visible to your key.",
    include: true,
  },
  {
    operationId: "IncidentsController_showByTag",
    name: "get_incident_by_tag",
    description:
      "Get one incident by its exact tag (e.g. `incident.binance_hack.20261030`). Same incident object as get_incident. The tag is sent verbatim. A DELETED incident is still returned to its owner org and to global keys, with `status: DELETED`. API error 404 when no incident holds that tag or it is not visible to your key.",
    include: true,
  },
  {
    operationId: "IncidentsController_search",
    name: "search_incidents",
    description:
      "List incidents visible to your key. Optional filters: `name`, `status` (ONE of ACTIVE or DELETED, default ACTIVE), `isPublicInfo`. `limit` is 1-100 (default 50). Returns `{items, nextCursor}`. Pages may be short or even empty before the end of the list: ALWAYS pass `nextCursor` back as `cursor` until it is null, and only then treat the list as complete. Every item always includes `traceSniffingThresholdUsd` (number or null).",
    include: true,
  },
  {
    operationId: "IncidentsController_update",
    name: "update_incident",
    description:
      "Partially update an incident, identified by `incidentId` (the UUID `id` returned by create_incident / search_incidents): send only the fields to change among `name`, `description`, `reference`, `isPublicInfo`, `traceSniffingThresholdUsd`; omitted fields stay as they are. The `tag` is immutable and is not an input of this tool. Changing `incidentDate` returns API error 400, because the tag carries the date. Making an incident public needs a `write_address_global` key (API error 403 otherwise). API error 404 when it does not exist or is not visible.\n\n" +
      TRACE_SNIFFING_THRESHOLD_NOTE +
      " On update, omit it = unchanged; pass null to clear it.",
    include: true,
    omitArgs: ["tag"],
  },
  {
    operationId: "IncidentsController_destroy",
    name: "delete_incident",
    description:
      "Soft-delete an incident, identified by `incidentId` (the UUID `id` returned by create_incident / search_incidents); idempotent. The incident's tag is NOT removed from the addresses it is on and is never reused. A DELETED incident stays visible to its owner org and to global read keys, and its tag can still be removed from addresses with remove_address_tag by the owner org or a `write_address_global` key. Returns `null` on success. API error 403 without permission, 404 when it does not exist or is not visible.",
    include: true,
  },
  {
    operationId: "IncidentMembershipController_listAddresses",
    name: "get_incident_addresses",
    description:
      "List the addresses tagged with an incident (`incidentId`: its UUID `id`, as returned by create_incident / search_incidents). Returns `{items: [{address, network, tag, createdAt, createdBy}], nextCursor}`; `network` is `evm_eoa` for every EVM chain. `limit` is optional. Pages may be short or empty before the end: pass `nextCursor` back as `cursor` unchanged (it is opaque) until it is null. API error 400 for a bad cursor, 404 when the incident does not exist or is not visible.",
    include: true,
  },
  {
    operationId: "IncidentMembershipController_listIncidents",
    name: "get_address_incidents",
    description:
      "List the incidents an address is tagged with. Input: `address` and an optional `network` filter (EVM chains are normalised to `evm_eoa`). Returns `{items: [{network, tag, incident}]}` where `incident` is the full incident object. An address that is not visible to your key gives `items: []` (HTTP 200), not a 404. API error 500 if an incident lookup fails.",
    include: true,
  },

  // === Common/Metadata Operations ===
  {
    operationId: "ApiCommonController_getNetworks",
    name: "get_networks",
    description: "Get list of supported blockchain networks",
    include: true,
  },
  {
    operationId: "ApiCommonController_getTypes",
    name: "get_types",
    description: "Get list of available address types",
    include: true,
  },

  // === Account Management (Admin) - EXCLUDED ===
  {
    operationId: "ApiAccountController_create",
    name: "create_account",
    description: "Create a new API account",
    include: false, // Admin operation
  },
  {
    operationId: "ApiAccountController_destroy",
    name: "delete_account",
    description: "Delete an API account",
    include: false, // Admin operation
  },
  {
    operationId: "ApiAccountController_show",
    name: "get_account",
    description: "Get API account details",
    include: false, // Admin operation
  },
  {
    operationId: "ApiAccountController_roles",
    name: "get_account_roles",
    description: "Get available account roles",
    include: false, // Admin operation
  },

  // === File Operations - EXCLUDED ===
  {
    operationId: "ApiAddressFileController_upload",
    name: "upload_address_file",
    description: "Upload a file for an address",
    include: false, // File upload not supported via MCP
  },
  {
    operationId: "ApiAddressFileController_list",
    name: "list_address_files",
    description: "List files for an address",
    include: false, // Not currently exposed
  },
  {
    operationId: "ApiAddressFileController_restore",
    name: "restore_address_file",
    description: "Restore a deleted file for an address",
    include: false, // Not currently exposed
  },
  {
    operationId: "ApiAddressFileController_destroy",
    name: "delete_address_file",
    description: "Delete a file for an address",
    include: false, // Not currently exposed
  },

  // === Legacy API - EXCLUDED ===
  {
    operationId: "ApiAddressController_search",
    name: "legacy_search_address",
    description: "Legacy address search endpoint",
    include: false, // Legacy endpoint
  },
];

/**
 * Get only the tools that should be included
 */
export function getIncludedToolConfigs(): ToolConfig[] {
  return toolConfigs.filter((config) => config.include);
}

/**
 * Get tool config by operationId
 */
export function getToolConfigByOperationId(operationId: string): ToolConfig | undefined {
  return toolConfigs.find((config) => config.operationId === operationId);
}

/**
 * Get every included tool config for an operationId. Several tools can share
 * one operationId (e.g. search_addresses and get_auto_tracer_data both drive
 * `GET /addresses`), each with its own name/description/presetArgs.
 */
export function getIncludedToolConfigsByOperationId(operationId: string): ToolConfig[] {
  return toolConfigs.filter(
    (config) => config.operationId === operationId && config.include
  );
}

/**
 * Get tool config by tool name
 */
export function getToolConfigByName(name: string): ToolConfig | undefined {
  return toolConfigs.find((config) => config.name === name);
}
