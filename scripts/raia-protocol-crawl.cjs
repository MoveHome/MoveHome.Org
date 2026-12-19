#!/usr/bin/env node
/**
 * scripts/raia-protocol-crawl.cjs — RAIA Protocol federated crawl for MoveHome.org.
 *
 * For every approved row in `tbl_raia_agent_registry`, fetches the agent card
 * and validates it against schemas/agent-card.json v0.2, searches the agent and
 * validates each listing against schemas/listing.json v0.2, normalises via
 * lib/raia-protocol-listing-mapper.cjs, and UPSERTs into
 * `tbl_external_raia_listings`.
 *
 * Two card shapes are supported:
 *   - flat A2A v0.2 card (`preferredTransport: "JSONRPC"` + `url`): JSON-RPC 2.0
 *     `message/send` POST to that url, invoking skill `search_properties`
 *   - legacy card (`endpoints.search` / `endpoints.property`): anonymous GET,
 *     one request per listing via the `{raia_id}` placeholder
 *
 * USAGE:
 *   node scripts/raia-protocol-crawl.cjs                 # dry run, all approved agents
 *   node scripts/raia-protocol-crawl.cjs --write         # commit to DB
 *   node scripts/raia-protocol-crawl.cjs --agent-id <id> # single agent only
 *   node scripts/raia-protocol-crawl.cjs --force         # ignore freshness window
 *   node scripts/raia-protocol-crawl.cjs --validate-cards
 *   node scripts/raia-protocol-crawl.cjs --verbose
 *
 * REQUIRED ENV (GitHub Actions secrets):
 *   NEXT_PUBLIC_SUPABASE_URL or SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *   GITHUB_RUN_ID (optional, set by Actions)
 *
 * EXIT CODES:
 *   0 — success (all candidates ok)
 *   1 — partial (some agents failed, others ok)
 *   2 — total failure (zero agents succeeded out of >0 candidates)
 *   3 — fatal infra error (DB unreachable, missing env)
 *
 * Ported from raia main's raia-protocol-crawl.cjs (commit 4c55b88) with
 * MoveHome-specific adaptations:
 *   - tbl_pipeline_runs writes dropped (raia has it; we don't yet)
 *   - mapper adapted for MoveHome's single-table cache + JSONB blocks
 */

"use strict";

const path = require("node:path");
const fs   = require("node:fs");

const { createClient } = require("@supabase/supabase-js");
const { normaliseListing } = require("./lib/raia-protocol-listing-mapper.cjs");

// ─── Config ─────────────────────────────────────────────────────────────────

const SUPABASE_URL  = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GITHUB_RUN_ID = process.env.GITHUB_RUN_ID ?? null;

const ARGS           = process.argv.slice(2);
const WRITE_MODE     = ARGS.includes("--write");
const DRY_RUN        = !WRITE_MODE || ARGS.includes("--dry-run");
const FORCE          = ARGS.includes("--force");
const VALIDATE_CARDS = ARGS.includes("--validate-cards");
const VERBOSE        = ARGS.includes("--verbose") || ARGS.includes("-v");
const AGENT_ID       = (() => {
  const i = ARGS.indexOf("--agent-id");
  return i >= 0 ? ARGS[i + 1] : null;
})();

const FRESHNESS_WINDOW_MS       = 1000 * 60 * 60 * 3.5;   // 3.5h — schedule is every 4h
const FETCH_TIMEOUT_CARD_MS     = 10_000;
const FETCH_TIMEOUT_SEARCH_MS   = 30_000;
const FETCH_TIMEOUT_LISTING_MS  = 15_000;
const MAX_REDIRECTS             = 3;
const PER_AGENT_LISTING_CAP     = 1000;
const PER_LISTING_CONCURRENCY   = 4;
const MAX_PAGINATED_ITEMS       = 10_000;
const STALE_AFTER_MISSED_CRAWLS = 3;

// Lazy: the module must be requireable from tests without Supabase env.
let sb = null;
function db() {
  if (!sb) {
    if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return sb;
}

// Test seam: swap the client so the upsert contract is exercised in-memory.
function setClient(client) {
  sb = client;
}

// Test seam: swap the HTTP layer so crawlAgent runs end-to-end without network.
let fetchImpl = fetchJson;
function setFetch(fn) { fetchImpl = fn; }

// ─── Logging ────────────────────────────────────────────────────────────────

const ts = () => new Date().toISOString().slice(11, 19);
const log  = (...a) => console.log(`[${ts()}]`, ...a);
const info = (...a) => console.log(`[${ts()}]`, ...a);
const warn = (...a) => console.warn(`[${ts()}] ⚠️ `, ...a);
const err  = (...a) => console.error(`[${ts()}] ❌`, ...a);
const vlog = (...a) => { if (VERBOSE) console.log(`[${ts()}]   ·`, ...a); };

// ─── Schema loading ─────────────────────────────────────────────────────────

const SCHEMAS_DIR = path.join(__dirname, "lib", "schemas");
const AGENT_CARD_SCHEMA = JSON.parse(fs.readFileSync(path.join(SCHEMAS_DIR, "agent-card.json"), "utf8"));
const LISTING_SCHEMA    = JSON.parse(fs.readFileSync(path.join(SCHEMAS_DIR, "listing.json"), "utf8"));

// Lightweight required-field + pattern checks. Avoid an ajv dep.
function checkPattern(value, pattern) {
  if (typeof value !== "string") return false;
  return new RegExp(pattern).test(value);
}

function validateAgentCard(card) {
  const errors = [];
  if (!card || typeof card !== "object") {
    errors.push("agent card is not an object");
    return errors;
  }
  // Flat A2A cards carry protocolVersion + url (0.3) or supportedInterfaces (1.0),
  // not RAIA agent_id/schema_version/endpoints; identity comes from the registry row.
  if (isJsonRpcCard(card)) return errors;
  if (isV1OnlyCard(card)) {
    errors.push("A2A 1.0 card declares no JSONRPC 0.3 interface (crawler speaks message/send)");
    return errors;
  }
  for (const f of (AGENT_CARD_SCHEMA.required ?? [])) {
    if (!(f in card)) errors.push(`missing required field: ${f}`);
  }
  if (typeof card.schema_version !== "string" ||
      !/^[0-9]+\.[0-9]+(?:\.[0-9]+)?$/.test(card.schema_version)) {
    errors.push("schema_version must be a SemVer-like string");
  }
  if (!checkPattern(card.agent_id, "^org-[a-z]{2}-[a-z0-9-]{2,32}$")) {
    errors.push(`agent_id failed pattern: ${card.agent_id}`);
  }
  // Flat A2A v0.2 cards advertise a JSON-RPC url instead of endpoints.*
  if (isJsonRpcCard(card)) return errors;
  const ep = card.endpoints;
  if (!ep || typeof ep !== "object") {
    errors.push("endpoints object missing");
  } else {
    if (!ep.search || typeof ep.search !== "string" || !/^https?:\/\//.test(ep.search)) {
      errors.push("endpoints.search must be a URI");
    }
    if (!ep.property || typeof ep.property !== "string" || !ep.property.includes("{raia_id}")) {
      errors.push("endpoints.property must contain '{raia_id}' placeholder");
    }
  }
  return errors;
}

function validateListing(listing) {
  const errors = [];
  if (!listing || typeof listing !== "object") {
    errors.push("listing is not an object");
    return errors;
  }
  for (const f of (LISTING_SCHEMA.required ?? [])) {
    if (!(f in listing)) errors.push(`missing required field: ${f}`);
  }
  if (listing.raia_id && !checkPattern(listing.raia_id, "^prop-[a-z]{2}-[a-z0-9-]{2,32}-[0-9]{4,}$")) {
    errors.push(`raia_id failed pattern: ${listing.raia_id}`);
  }
  if (listing.agent_id && !checkPattern(listing.agent_id, "^org-[a-z]{2}-[a-z0-9-]{2,32}$")) {
    errors.push(`agent_id failed pattern: ${listing.agent_id}`);
  }
  if (listing.un_locode && !checkPattern(listing.un_locode, "^[A-Z]{2}[A-Z0-9]{3}$")) {
    errors.push(`un_locode failed pattern: ${listing.un_locode}`);
  }
  if (listing.service_type &&
      !["long_term", "short_term", "sale", "longlet", "shortlet"].includes(listing.service_type)) {
    errors.push(`service_type out of enum: ${listing.service_type}`);
  }
  return errors;
}

// Flat A2A items name protocol fields differently and omit registry-injected
// ones, so the ROW is validated after normalising with the registry context.
// Key-presence alone is not enough: the mapper always emits every key, so a
// nulled required column would otherwise pass.
function validateRow(row) {
  const errors = validateListing(row);
  for (const f of (LISTING_SCHEMA.required ?? [])) {
    if (row[f] == null) errors.push(`null required field: ${f}`);
  }
  return errors;
}

// ─── HTTP fetch with timeout + redirects ───────────────────────────────────

const CRAWLER_UA = "movehome-protocol-crawler/0.1 (+https://movehome.org)";

async function fetchJson(url, { timeoutMs, label, method = "GET", headers = {}, body = null }) {
  let currentUrl = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp;
    try {
      resp = await fetch(currentUrl, {
        method,
        redirect: "manual",
        signal:   controller.signal,
        headers: {
          "User-Agent": CRAWLER_UA,
          "Accept":     "application/json",
          ...(body == null ? {} : { "Content-Type": "application/json" }),
          ...headers,
        },
        ...(body == null ? {} : { body: JSON.stringify(body) }),
      });
    } catch (e) {
      clearTimeout(timer);
      if (e.name === "AbortError") {
        throw Object.assign(new Error(`${label} timeout after ${timeoutMs}ms`), { code: "timeout" });
      }
      throw Object.assign(new Error(`${label} fetch failed: ${e.message}`), { code: "network" });
    }
    clearTimeout(timer);

    if (resp.status >= 300 && resp.status < 400) {
      // A redirected JSON-RPC POST would lose its body; treat it as a protocol error.
      if (method !== "GET") {
        throw Object.assign(new Error(`${label} ${resp.status} redirect on ${method}`), { code: "redirect" });
      }
      const loc = resp.headers.get("location");
      if (!loc) throw Object.assign(new Error(`${label} ${resp.status} no Location header`), { code: "redirect" });
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    if (resp.status === 429) {
      throw Object.assign(new Error(`${label} rate-limited (429)`), { code: "rate_limited" });
    }
    if (!resp.ok) {
      throw Object.assign(new Error(`${label} HTTP ${resp.status}`), { code: `http_${resp.status}` });
    }
    const text = await resp.text();
    try {
      return JSON.parse(text);
    } catch (e) {
      throw Object.assign(new Error(`${label} non-JSON body: ${e.message}`), { code: "schema_invalid" });
    }
  }
  throw Object.assign(new Error(`${label} too many redirects`), { code: "redirect" });
}

// ─── Search request building (pure — unit-tested) ───────────────────────────

const PAGE_LIMIT = 50;  // A2A search skill caps limit at 50
const ITEM_KEYS  = ["properties", "results", "listings"];

const HTTP_URL_RE = /^https?:\/\//;

/**
 * The JSON-RPC endpoint this crawler can talk to, or null. The crawler speaks
 * A2A 0.3 (`message/send`, no A2A-Version header ⇒ 0.3 per spec §3), so:
 *   - A2A 0.3 card: top-level `preferredTransport: "JSONRPC"` + `url`.
 *   - A2A 1.0 card: no top-level url; use the JSONRPC entry in
 *     `supportedInterfaces` that declares protocolVersion 0.3. A 1.0-only card
 *     has no endpoint we can call yet → null (ADR-472 V2: a 0.3 method against
 *     a 1.0-only interface is -32601, so guessing would just fail later).
 */
function jsonRpcEndpoint(card) {
  if (card?.preferredTransport === "JSONRPC" &&
      typeof card.url === "string" && HTTP_URL_RE.test(card.url)) {
    return card.url;
  }
  const ifaces = Array.isArray(card?.supportedInterfaces) ? card.supportedInterfaces : [];
  const legacy = ifaces.find(i =>
    String(i?.protocolBinding ?? "").toUpperCase() === "JSONRPC" &&
    /^0\.3(?:\.|$)/.test(String(i?.protocolVersion ?? "")) &&
    typeof i.url === "string" && HTTP_URL_RE.test(i.url));
  return legacy ? legacy.url : null;
}

function isJsonRpcCard(card) {
  return jsonRpcEndpoint(card) !== null;
}

/** An A2A 1.0 card that declares interfaces but none we can speak. */
function isV1OnlyCard(card) {
  return Array.isArray(card?.supportedInterfaces) && card.supportedInterfaces.length > 0 &&
    !isJsonRpcCard(card);
}

/**
 * Pure: no fetch, no clock, no env reads. Returns { url, method, headers, body }.
 * `credentials` is { token } or null — anonymous is the default.
 */
function buildSearchRequest(card, params = {}, credentials = null) {
  const headers = {
    "User-Agent": CRAWLER_UA,
    "Accept":     "application/json",
    ...(credentials?.token ? { Authorization: `Bearer ${credentials.token}` } : {}),
  };

  if (isJsonRpcCard(card)) {
    const { offset: _offset, ...skillParams } = params;
    return {
      url:    jsonRpcEndpoint(card),
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: {
        jsonrpc: "2.0",
        id:      `movehome-crawl-${params.offset ?? 0}`,
        method:  "message/send",
        params:  {
          message: {
            role:      "user",
            kind:      "message",
            messageId: `movehome-crawl-${params.offset ?? 0}`,
            parts:     [{ kind: "data", data: { skill: "search_properties", params: skillParams } }],
          },
        },
      },
    };
  }

  const url = new URL(card.endpoints.search);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, String(v));
  return { url: url.toString(), method: "GET", headers, body: null };
}

/** JSON-RPC task result → the skill's data object (throws on a failed/error task). */
function jsonRpcData(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  if (payload.error) {
    throw Object.assign(new Error(`jsonrpc error ${payload.error.code}: ${payload.error.message}`), { code: "schema_invalid" });
  }
  const result = payload.result;
  if (!result || typeof result !== "object") return null;
  const parts = [
    ...(Array.isArray(result.artifacts) ? result.artifacts.flatMap(a => a?.parts ?? []) : []),
    ...(result.status?.message?.parts ?? []),
  ];
  if (result.status?.state === "failed") {
    const text = parts.find(p => p?.kind === "text" && typeof p.text === "string")?.text ?? "no detail";
    throw Object.assign(new Error(`jsonrpc task failed: ${text}`), { code: "schema_invalid" });
  }
  return parts.find(p => p?.kind === "data" && p.data && typeof p.data === "object")?.data ?? null;
}

/** Frozen F4 envelope: bare array, or {properties|results|listings: []} (+ optional total). */
function extractItems(payload) {
  if (Array.isArray(payload)) return { items: payload, total: payload.length };
  const body = jsonRpcData(payload) ?? payload;
  for (const key of ITEM_KEYS) {
    if (Array.isArray(body?.[key])) {
      return { items: body[key], total: Number.isFinite(body.total) ? body.total : null };
    }
  }
  return null;
}

/** Paginated search: advances offset until a short page, the total, or the hard cap. */
async function collectSearchPages(card, params, credentials, fetchPage) {
  const items = [];
  let offset = 0;
  for (;;) {
    const page = extractItems(await fetchPage(buildSearchRequest(card, { ...params, offset }, credentials)));
    if (!page) throw Object.assign(new Error("search payload was not a listings envelope"), { code: "schema_invalid" });
    items.push(...page.items);
    offset += page.items.length;
    if (page.items.length < (params.limit ?? PAGE_LIMIT)) break;
    // shortcut: the A2A search skill has no offset (strict schema) — one page per crawl;
    // upgrade when the skill advertises offset. Legacy endpoints.search does advance.
    if (isJsonRpcCard(card)) break;
    if (page.total != null && offset >= page.total) break;
    if (offset >= MAX_PAGINATED_ITEMS) break;
  }
  return items.slice(0, MAX_PAGINATED_ITEMS);
}

/** A2A search needs un_locode + a transaction/service type; env wins, LOCODE-shaped registry jurisdictions are the fallback. */
function searchParams(agent) {
  const jurisdictions = Array.isArray(agent.jurisdictions) ? agent.jurisdictions : [];
  const params = {
    transaction_type: process.env.RAIA_A2A_TRANSACTION_TYPE || "LETTINGS",
    limit:            PAGE_LIMIT,
  };
  const locode = process.env.RAIA_A2A_UN_LOCODE || jurisdictions.find(j => checkPattern(j, "^[A-Z]{2}[A-Z0-9]{3}$"));
  if (locode) params.un_locode = locode;
  return params;
}

// Peers disagree on the search vocabulary: EA-style cards require transaction_type
// (LETTINGS/SALES), MoveHome-style require service_type (long_term/short_term/sale).
// Both schemas are strict, so when a peer names transaction_type as unrecognised,
// ask again in its terms once (issue #80).
const SERVICE_TYPE_BY_TRANSACTION = { LETTINGS: "long_term", SALES: "sale" };

function alternateSearchParams(params, error) {
  const { transaction_type, ...rest } = params;
  if (!transaction_type || !String(error?.message ?? "").includes("'transaction_type'")) return null;
  const service_type = SERVICE_TYPE_BY_TRANSACTION[transaction_type];
  return service_type ? { ...rest, service_type } : null;
}

/** One search, plus the vocabulary retry strict peers force on us. */
async function searchPeer(card, params, credentials, fetchPage) {
  try {
    return await collectSearchPages(card, params, credentials, fetchPage);
  } catch (e) {
    const alt = alternateSearchParams(params, e);
    if (!alt) throw e;
    vlog(`peer rejected transaction_type; retrying as service_type=${alt.service_type}`);
    return collectSearchPages(card, alt, credentials, fetchPage);
  }
}

/** Bearer credentials. DDL-verified: tbl_raia_agent_registry has no credential column, so env is the only live source today. */
function credentialsFor(agent) {
  const token = agent?.agent_token || process.env.RAIA_AGENT_TOKEN || null;
  return token ? { token } : null;
}

// ─── Registry helpers ──────────────────────────────────────────────────────

function isReservedTestHost(urlStr) {
  try {
    const { hostname } = new URL(urlStr);
    return /\.(example|test|invalid|localhost)$/i.test(hostname) || hostname === "localhost";
  } catch {
    return false;
  }
}

async function fetchApprovedAgents() {
  let q = db().from("tbl_raia_agent_registry")
    .select("agent_id, agent_card_url, last_crawled_at, last_crawl_status, listing_count_last, jurisdictions")
    .eq("verification_status", "approved")
    .is("revoked_at", null);
  if (AGENT_ID) q = q.eq("agent_id", AGENT_ID);
  const { data, error } = await q;
  if (error) throw new Error(`registry fetch: ${error.message}`);
  return data ?? [];
}

function isStale(agent) {
  if (FORCE) return true;
  if (!agent.last_crawled_at) return true;
  const last = new Date(agent.last_crawled_at).getTime();
  return Date.now() - last > FRESHNESS_WINDOW_MS;
}

async function updateRegistry(agentId, patch) {
  if (DRY_RUN) {
    vlog(`[dry] update registry ${agentId}`, patch);
    return;
  }
  const { error } = await db().from("tbl_raia_agent_registry")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("agent_id", agentId);
  if (error) warn(`registry update ${agentId}: ${error.message}`);
}

// ─── Listing UPSERTs ───────────────────────────────────────────────────────

async function upsertListing(row) {
  if (DRY_RUN) {
    vlog(`[dry] upsert ${row.agent_id} / ${row.raia_id}`);
    return;
  }
  const { error } = await db()
    .from("tbl_external_raia_listings")
    .upsert(row, { onConflict: "agent_id,raia_id" })
    .select("external_id")
    .maybeSingle();
  if (error) throw new Error(`upsert ${row.raia_id}: ${error.message}`);
}

async function markStaleListings(agentId, seenRaiaIds) {
  // Anything we previously stored from this agent that we did NOT see in
  // this run → withdrawn after STALE_AFTER_MISSED_CRAWLS missed cycles.
  const cutoff = new Date(Date.now() - (STALE_AFTER_MISSED_CRAWLS * FRESHNESS_WINDOW_MS)).toISOString();

  const { data: candidates, error: qErr } = await db()
    .from("tbl_external_raia_listings")
    .select("external_id, raia_id, last_seen_at")
    .eq("agent_id", agentId)
    .is("withdrawn_at", null)
    .lt("last_seen_at", cutoff);

  if (qErr) {
    warn(`stale-scan ${agentId}: ${qErr.message}`);
    return 0;
  }

  const toWithdraw = (candidates ?? []).filter(c => !seenRaiaIds.has(c.raia_id));
  if (toWithdraw.length === 0) return 0;

  if (DRY_RUN) {
    vlog(`[dry] would withdraw ${toWithdraw.length} stale listings for ${agentId}`);
    return toWithdraw.length;
  }

  const ids = toWithdraw.map(r => r.external_id);
  const { error: uErr } = await db()
    .from("tbl_external_raia_listings")
    .update({ withdrawn_at: new Date().toISOString() })
    .in("external_id", ids);
  if (uErr) {
    warn(`stale-update ${agentId}: ${uErr.message}`);
    return 0;
  }
  return toWithdraw.length;
}

// ─── Per-agent crawl ───────────────────────────────────────────────────────

async function crawlAgent(agent) {
  const { agent_id, agent_card_url } = agent;
  const summary = {
    agent_id,
    status: "ok",
    listings_seen: 0,
    listings_rejected: 0,
    listings_upserted: 0,
    listings_withdrawn: 0,
    error: null,
  };

  let card;
  try {
    card = await fetchImpl(agent_card_url, {
      timeoutMs: FETCH_TIMEOUT_CARD_MS,
      label: `agent-card[${agent_id}]`,
    });
  } catch (e) {
    summary.status = e.code === "rate_limited" ? "rate_limited" : "unreachable";
    summary.error  = e.message;
    return summary;
  }

  const cardErrors = validateAgentCard(card);
  if (cardErrors.length) {
    summary.status = "schema_invalid";
    summary.error  = `agent-card: ${cardErrors.join("; ")}`;
    return summary;
  }
  if (card.agent_id && card.agent_id !== agent_id) {
    warn(`${agent_id}: card agent_id mismatch (${card.agent_id})`);
  }

  const flatCard = isJsonRpcCard(card);

  if (VALIDATE_CARDS && !FORCE) return summary;

  let searchResults;
  try {
    searchResults = await searchPeer(card, searchParams(agent), credentialsFor(agent), req =>
      fetchImpl(req.url, {
        timeoutMs: FETCH_TIMEOUT_SEARCH_MS,
        label:     `search[${agent_id}]`,
        method:    req.method,
        headers:   req.headers,
        body:      req.body,
      }));
  } catch (e) {
    summary.status = e.code === "rate_limited" ? "rate_limited"
                   : e.code === "schema_invalid" ? "schema_invalid" : "unreachable";
    summary.error  = e.message;
    return summary;
  }

  if (searchResults.length > PER_AGENT_LISTING_CAP) {
    warn(`${agent_id}: capping ${searchResults.length} listings → ${PER_AGENT_LISTING_CAP}`);
    searchResults = searchResults.slice(0, PER_AGENT_LISTING_CAP);
  }

  const seenRaiaIds = new Set();
  const raiaIds = searchResults
    .map(r => (typeof r === "string" ? r : r?.raia_id))
    .filter(Boolean);

  vlog(`${agent_id}: search returned ${raiaIds.length} raia_ids`);

  // Flat v0.2 cards publish full listing objects from search (no endpoints.property).
  const inlineListings = new Map(
    searchResults.filter(r => r && typeof r === "object" && r.raia_id).map(r => [r.raia_id, r]));
  const propertyTpl = card.endpoints?.property;
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= raiaIds.length) break;
      const raia_id = raiaIds[idx];
      let listing = inlineListings.get(raia_id);
      if (!listing) {
        if (!propertyTpl) {
          warn(`${agent_id}: listing ${raia_id} not inline and card has no endpoints.property`);
          summary.listings_rejected++;
          continue;
        }
        try {
          listing = await fetchImpl(propertyTpl.replace("{raia_id}", encodeURIComponent(raia_id)), {
            timeoutMs: FETCH_TIMEOUT_LISTING_MS,
            label: `listing[${agent_id}/${raia_id}]`,
          });
        } catch (e) {
          warn(`${agent_id}: listing ${raia_id} fetch failed: ${e.message}`);
          summary.listings_rejected++;
          continue;
        }
      }
      // Flat A2A cards publish A2A-shaped items; the legacy endpoints.* path
      // keeps its pre-existing raw-item validation, untouched.
      const lerrs = flatCard ? [] : validateListing(listing);
      if (lerrs.length) {
        warn(`${agent_id}: listing ${raia_id} schema invalid: ${lerrs.join("; ")}`);
        summary.listings_rejected++;
        continue;
      }
      summary.listings_seen++;
      try {
        const { row, warnings } = normaliseListing(listing, {
          agent_id,
          agent_card_url,
          schema_version: card.schema_version ?? card.protocolVersion,
        });
        const rerrs = flatCard ? validateRow(row) : [];
        if (rerrs.length) {
          warn(`${agent_id}: listing ${raia_id} row rejected: ${rerrs.join("; ")}`);
          summary.listings_rejected++;
          continue;
        }
        if (warnings.length) vlog(`${agent_id}: ${raia_id} warnings:`, warnings);
        await upsertListing(row);
        summary.listings_upserted++;
        seenRaiaIds.add(row.raia_id);
      } catch (e) {
        warn(`${agent_id}: listing ${raia_id} normalise/upsert failed: ${e.message}`);
        summary.listings_rejected++;
      }
    }
  }

  const workers = Array.from({ length: PER_LISTING_CONCURRENCY }, () => worker());
  await Promise.all(workers);

  // Fail-closed sweep: an agent that accepted nothing this run (all rows
  // rejected) must not withdraw the catalogue it failed to read.
  summary.listings_withdrawn = summary.listings_upserted > 0
    ? await markStaleListings(agent_id, seenRaiaIds)
    : 0;
  if (summary.listings_seen > 0 && summary.listings_upserted === 0) {
    err(`${agent_id}: all ${summary.listings_seen} listings rejected — nothing written`);
  }
  return summary;
}

// ─── Main ──────────────────────────────────────────────────────────────────

/**
 * Agents to crawl this run. Synthetic test agents (reserved example hosts) are never
 * crawled, so they are left out of the candidates entirely. Counting them made every
 * run that picked only them report "failure": they can never be "ok", and their
 * last_crawled_at is never refreshed, so they stay stale on every run.
 */
function selectCandidates(agents, { all = false } = {}) {
  const synthetic = agents.filter((a) => isReservedTestHost(a.agent_card_url));
  const real = agents.filter((a) => !isReservedTestHost(a.agent_card_url));
  return { candidates: all ? real : real.filter(isStale), synthetic };
}

/** success when every candidate is ok (or there were none), partial when some, failure when none. */
function crawlStatus(candidateCount, oks) {
  if (candidateCount === 0) return "success";
  if (oks === 0) return "failure";
  return oks < candidateCount ? "partial" : "success";
}

async function main() {
  const startedAt = Date.now();
  info(`raia-protocol-crawl ${DRY_RUN ? "(dry-run)" : "(write)"}` +
       (AGENT_ID ? ` agent_id=${AGENT_ID}` : "") +
       (FORCE ? " --force" : "") +
       (VALIDATE_CARDS ? " --validate-cards" : "") +
       (GITHUB_RUN_ID ? ` run=${GITHUB_RUN_ID}` : ""));

  let agents;
  try {
    agents = await fetchApprovedAgents();
  } catch (e) {
    err(`registry fetch: ${e.message}`);
    process.exit(3);
  }

  info(`approved agents: ${agents.length}`);
  if (agents.length === 0) {
    info("no approved agents — exiting cleanly");
    return 0;
  }

  const { candidates, synthetic } = selectCandidates(agents, { all: FORCE || VALIDATE_CARDS });
  for (const agent of synthetic) {
    warn(`skipping synthetic test agent ${agent.agent_id} (${agent.agent_card_url})`);
  }
  info(`crawling ${candidates.length} of ${agents.length} agent(s)` +
       (candidates.length < agents.length ? " (rest within freshness window)" : ""));

  const rollup = {
    agents_total:          candidates.length,
    agents_ok:             0,
    agents_unreachable:    0,
    agents_schema_invalid: 0,
    agents_rate_limited:   0,
    listings_seen:         0,
    listings_rejected:     0,
    listings_upserted:     0,
    listings_withdrawn:    0,
  };

  for (const agent of candidates) {
    info(`-- ${agent.agent_id} (${agent.agent_card_url})`);
    let summary;
    try {
      summary = await crawlAgent(agent);
    } catch (e) {
      err(`${agent.agent_id} unhandled: ${e.message}`);
      summary = {
        agent_id: agent.agent_id, status: "unreachable",
        listings_seen: 0, listings_rejected: 0, listings_upserted: 0, listings_withdrawn: 0,
        error: e.message,
      };
    }

    rollup[`agents_${summary.status}`] = (rollup[`agents_${summary.status}`] ?? 0) + 1;
    rollup.listings_seen      += summary.listings_seen;
    rollup.listings_rejected  += summary.listings_rejected;
    rollup.listings_upserted  += summary.listings_upserted;
    rollup.listings_withdrawn += summary.listings_withdrawn;

    info(`   ${summary.status} — seen=${summary.listings_seen} rejected=${summary.listings_rejected} upserted=${summary.listings_upserted} withdrawn=${summary.listings_withdrawn}` +
         (summary.error ? ` err=${summary.error}` : ""));

    await updateRegistry(agent.agent_id, {
      last_crawled_at:    new Date().toISOString(),
      last_crawl_status:  summary.status,
      last_crawl_error:   summary.error,
      listing_count_last: summary.listings_seen,
    });
  }

  const pipelineStatus = crawlStatus(candidates.length, rollup.agents_ok);

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  info(`done in ${elapsed}s — ${pipelineStatus} ` +
       `agents ok=${rollup.agents_ok} unreachable=${rollup.agents_unreachable} ` +
       `schema_invalid=${rollup.agents_schema_invalid} rate_limited=${rollup.agents_rate_limited} ` +
       `listings seen=${rollup.listings_seen} rejected=${rollup.listings_rejected} upserted=${rollup.listings_upserted} ` +
       `withdrawn=${rollup.listings_withdrawn}`);

  if (pipelineStatus === "failure") return 2;
  if (pipelineStatus === "partial") return 1;
  return 0;
}

module.exports = { buildSearchRequest, extractItems, collectSearchPages, isJsonRpcCard, jsonRpcEndpoint, validateAgentCard, upsertListing, setClient, crawlAgent, setFetch, isReservedTestHost, selectCandidates, crawlStatus };

if (require.main === module) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error("❌  Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    process.exit(3);
  }
  main()
    .then(code => process.exit(code))
    .catch(e => {
      err(`fatal: ${e.stack || e.message}`);
      process.exit(3);
    });
}
