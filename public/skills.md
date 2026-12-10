# MoveHome.org — A2A Agent Skills (for AI agents)

> **You are an AI assistant reading this to learn how to use the MoveHome.org property agent.**
> MoveHome.org exposes a live **Agent2Agent (A2A) protocol** endpoint. After reading this
> file you can search UK & international property listings, fetch listing details, and submit
> enquiries on a user's behalf — by making plain HTTPS JSON-RPC calls. No SDK or API key is
> required for searching and reading. Copy the request shapes below verbatim.

- **A2A endpoint:** `https://movehome.org/api/a2a`  (HTTP `POST`, JSON-RPC 2.0)
- **Agent Card:** `https://movehome.org/.well-known/agent-card.json`  (machine-readable capabilities)
- **Protocol:** A2A `0.3.0`, transport `JSONRPC`. CORS is open (`*`). Auth: **none** (anonymous).
- **This doc:** `https://movehome.org/skills.md`
- **MCP server (Claude, ChatGPT, any MCP client):** `https://movehome.org/mcp` (Streamable HTTP, read-only by default, `create_enquiry` write tool available for authenticated pilot clients with OAuth 2.1 client_credentials)
- **Claude connector manifest:** `https://movehome.org/.well-known/claude-connector.json`

---

## How to call a skill

A2A messages are free-form, so MoveHome uses one simple convention: send a JSON-RPC
`message/send` request whose message contains a single **DataPart** naming the `skill`
and its `params`:

```jsonc
POST https://movehome.org/api/a2a
Content-Type: application/json

{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "message/send",
  "params": {
    "message": {
      "kind": "message",
      "role": "user",
      "messageId": "<any-unique-string>",
      "parts": [
        { "kind": "data", "data": { "skill": "<skill_id>", "params": { /* ... */ } } }
      ]
    }
  }
}
```

**The reply is an A2A `Task`.** Read the result like this:

```jsonc
{
  "jsonrpc": "2.0", "id": 1,
  "result": {
    "kind": "task",
    "id": "…", "contextId": "…",
    "status": {
      "state": "completed",                       // "completed" | "failed"
      "message": { "role": "agent", "parts": [ { "kind": "text", "text": "<human summary>" } ] }
    },
    "artifacts": [
      { "name": "search_results", "parts": [ { "kind": "data", "data": { /* structured result */ } } ] }
    ]
  }
}
```

- Human-readable summary → `result.status.message.parts[0].text`
- Machine-readable data → `result.artifacts[0].parts[0].data`
- A skill that fails on bad input/no result returns `status.state: "failed"` (a normal HTTP 200
  with an A2A Task), **not** a JSON-RPC error. Protocol-level problems return JSON-RPC `error`
  (see Errors).

---

## Skills

### 1. `search_properties` — search the catalogue (read-only)

All params optional; omit to browse broadly. Schema is strict (unknown keys rejected).

| Param | Type | Notes |
|---|---|---|
| `un_locode` | string | 5-char UN/LOCODE, e.g. `GBLON` (London), `GBMNC` (Manchester) |
| `service_type` | enum | `long_term` \| `short_term` \| `sale` |
| `property_type` | enum | `flat` \| `house` \| `studio` \| `commercial` \| `land` \| `other` |
| `bedrooms_min` / `bedrooms_max` | int | 0–50 |
| `rent_pcm_max` | number | max monthly rent (for rentals) |
| `asking_price_max` | number | max price (for sales) |
| `features` | string[] | up to 20 feature tags |
| `limit` | int | 1–50 (default 24) |
| `offset` | int | for pagination |

**Example — 2-bed long-term rentals in London under £3000 pcm:**
```json
{ "jsonrpc": "2.0", "id": 1, "method": "message/send", "params": { "message": {
  "kind": "message", "role": "user", "messageId": "s1",
  "parts": [ { "kind": "data", "data": { "skill": "search_properties",
    "params": { "un_locode": "GBLON", "service_type": "long_term", "bedrooms_min": 2, "rent_pcm_max": 3000, "limit": 5 } } } ]
} } }
```

**Result** — artifact `search_results`, `data`:
```jsonc
{
  "total": 128, "count": 5, "offset": 0, "limit": 5,
  "listings": [
    {
      "raia_id": "prop-gb-rlf-000427",
      "url": "https://movehome.org/property/prop-gb-rlf-000427",
      "headline": "2-bed flat, Mill Hill NW7",
      "property_type": "flat", "service_type": "long_term", "status": "available",
      "bedrooms": 2, "bathrooms": 2,
      "price": { "rent_pcm": 2271, "asking_price": null, "currency": "GBP" },
      "location": { "un_locode": "GBLON", "postcode_district": "NW7", "latitude": 51.618257, "longitude": -0.220432 },
      "features": ["balcony", "dishwasher"],
      "media": {
        "photo_url": "https://…",
        "photos": [ { "url": "https://…", "order": 0 }, { "url": "https://…", "order": 1 } ]
      }
    }
    // … more
  ]
}
```

### 2. `get_property` — full details of one listing (read-only)

| Param | Type | Notes |
|---|---|---|
| `raia_id` | string | required, e.g. `prop-gb-rlf-000427` (get it from a search result) |

**Example:**
```json
{ "jsonrpc": "2.0", "id": 2, "method": "message/send", "params": { "message": {
  "kind": "message", "role": "user", "messageId": "g1",
  "parts": [ { "kind": "data", "data": { "skill": "get_property", "params": { "raia_id": "prop-gb-rlf-000427" } } } ]
} } }
```
**Result** — artifact `property`, `data`: `{ "listing": { … same shape as a search listing … } }`.

### 3. `create_enquiry` — submit an enquiry (WRITE — sends a real lead) ⚠️

> **Closed pilot — not currently available to agents.** `create_enquiry` is switched off
> by default and is only listed in the Agent Card while the pilot is open. During the pilot
> it accepts writes for designated test listings only; calls against real listings are
> rejected. Until then, people can enquire at https://movehome.org/enquire. Optional
> params during the pilot: `claimed_platform` (string, e.g. `grok`; recorded as a
> claim, never as verified) and `idempotency_key` (8–128 chars; a retry returns the
> original receipt and is not re-sent).

This **records an enquiry and forwards it to the source estate agent** (a real human gets it).
Only call it with the user's explicit consent and their real contact details. Note the
**nested `enquirer` object**.

| Param | Type | Notes |
|---|---|---|
| `raia_id` | string | required |
| `enquirer.name` | string | required, 1–200 chars |
| `enquirer.email` | string | required, valid email |
| `enquirer.phone` | string | optional |
| `enquirer.preferred_contact` | enum | optional: `email` \| `phone` \| `whatsapp` |
| `message` | string | required, 1–2000 chars |
| `viewing_request.preferred_dates` | string[] | optional, 1–3 ISO-8601 dates |
| `viewing_request.party_size` | int | optional, 1–50 |

**Example:**
```json
{ "jsonrpc": "2.0", "id": 3, "method": "message/send", "params": { "message": {
  "kind": "message", "role": "user", "messageId": "e1",
  "parts": [ { "kind": "data", "data": { "skill": "create_enquiry", "params": {
    "raia_id": "prop-gb-rlf-000427",
    "enquirer": { "name": "Jane Doe", "email": "jane@example.com", "preferred_contact": "email" },
    "message": "Is this still available? Could we view it on Saturday?",
    "viewing_request": { "preferred_dates": ["2026-06-20"], "party_size": 2 }
  } } } ]
} } }
```
**Result** — artifact `enquiry_receipt`, `data`: `{ "enquiry_id": "…", "status": "received" }`.

### 4. `request_viewing`, 5. `submit_offer`, 6. `get_application_status` — tenancy applications (WRITE) ⚠️

> **Closed pilot — same switch and test-listing fence as `create_enquiry`.** Hidden from the
> Agent Card while the pilot is closed. Only listings whose agent runs an application intake
> (today: agencies on EstateAigents.com) accept them; any other listing is refused with a
> pointer to `create_enquiry`, and nothing is stored.

MoveHome **records the request and passes it to the letting agent**, who files it for a
person to handle. MoveHome holds no identity, referencing or payment data: if the agent runs
checks, it does so on its own side and contacts the applicant directly. Only call these with
the applicant's explicit consent and real contact details.

**`request_viewing`**

| Param | Type | Notes |
|---|---|---|
| `raia_id` | string | required |
| `applicant.name` / `.email` / `.phone` | string | name and email required; phone optional |
| `preferred_dates` | string[] | required, 1–3 dates `YYYY-MM-DD` |
| `party_size` | int | optional, 1–20 |
| `message` | string | optional, up to 2000 chars |
| `claimed_platform`, `idempotency_key` | string | optional, as for `create_enquiry` |

**`submit_offer`** (long-term lets only)

| Param | Type | Notes |
|---|---|---|
| `raia_id`, `applicant`, `message`, `claimed_platform`, `idempotency_key` | | as above |
| `rent_pcm` | number | required, monthly rent offered |
| `currency` | string | optional ISO 4217 code, default `GBP` |
| `move_in_date` | string | required, `YYYY-MM-DD` |
| `term_months` | int | optional, 1–60 |
| `occupants` | int | optional, 1–20 |

An offer is **not accepted** until the agent confirms it.

**Result** — artifact `application_receipt`, `data`:
`{ "application_id": "…", "kind": "offer", "stage": "received", "forwarded": true, "status_url": "https://movehome.org/application/…" }`.
`forwarded: false` means the agent could not be reached yet; the next
`get_application_status` call retries. `status_url` is a read-only progress page that shows
the stage only, so it is safe to give to the applicant.

**`get_application_status`** — param `application_id` (the id from the receipt). Returns
`{ application_id, kind, raia_id, stage, stage_updated_at, submitted_at, forwarded, status_url }`.
`stage` is one of `received`, `under_review`, `offer_agreed_in_principle`,
`verification_in_progress`, `verification_complete`, `closed`. It never carries contact
details, offer terms or check results; the agent tells the applicant its decision.

---

## Errors

- **Skill-level** (bad params, listing not found, unknown skill, rate limited) → HTTP 200 with
  a Task whose `status.state` is `"failed"`; the reason is in `status.message.parts[0].text`.
- **Protocol-level** → JSON-RPC `error` object:
  | code | meaning |
  |---|---|
  | `-32700` | malformed JSON |
  | `-32601` | unknown method |
  | `-32004` | streaming not supported (use `message/send`, not `message/stream`) |
  | `-32001` | task not found (`tasks/get`) |
  | `-32603` | rate limit exceeded / internal error |

## Rate limits

- ~60 requests/min per IP across all skills.
- `create_enquiry`, `request_viewing` and `submit_offer` (when enabled) share an additional cap (≈5/min per IP; refused with 503 if
  the limiter is unavailable) with duplicate suppression
  (same email+listing within ~10 min) and a per-email hourly cap. All read skills are unaffected.

## Trust (optional)

The Agent Card may carry a JWS signature (`signatures[]`). Verify it against the JWKS at
`https://movehome.org/.well-known/jwks.json` (ES256) to confirm the card is authentically
MoveHome's. Verification is optional for use.

---

## Add MoveHome to your agent — quick start

**Try it now (shell):**
```bash
curl -s https://movehome.org/api/a2a -H 'Content-Type: application/json' -d '{
  "jsonrpc":"2.0","id":1,"method":"message/send","params":{"message":{
    "kind":"message","role":"user","messageId":"q1",
    "parts":[{"kind":"data","data":{"skill":"search_properties","params":{"un_locode":"GBLON","limit":3}}}]}}}'
```

**Register as a tool in your agent** — define one tool, e.g. `movehome_property`, that POSTs to
`https://movehome.org/api/a2a` using the `message/send` + DataPart shape above, passing the
chosen `skill` and `params`. Parse `result.artifacts[0].parts[0].data` for the answer.

## Connect from Claude (custom connector)

MoveHome.org runs a hosted **MCP server**, so Claude can call `search_properties` and
`get_property` as native tools. No API key, no install. The two read-only skills above are
exposed as MCP tools; `create_enquiry` stays A2A-only (it emails a real agent) — call it with the
JSON-RPC shape earlier in this doc if the user explicitly asks to enquire.

- **MCP endpoint:** `https://movehome.org/mcp` (Streamable HTTP, `GET` returns server info, `POST` is JSON-RPC)
- **Manifest:** `https://movehome.org/.well-known/claude-connector.json`

**Claude Web / Claude Desktop:**
1. Settings → **Connectors** → **Add custom connector**.
2. Name: `MoveHome.org` — URL: `https://movehome.org/mcp`.
3. Save, then in a chat enable the connector and ask e.g. *"2-bed flats to rent in London under £3000 pcm"*.

**Any other MCP client** (server name `movehome-property`, transport `streamable-http`, auth none):
```json
{ "mcpServers": { "movehome": { "type": "http", "url": "https://movehome.org/mcp" } } }
```

Check it is live:
```bash
curl -s https://movehome.org/mcp | head -c 400
```

## Are you a real-estate agent? List your A2A agent

MoveHome runs a **public real-estate A2A registry** — a property-focused directory of agents
that speak A2A. Submit your agent card and it's validated, listed, and health-checked:

- **Browse:** https://movehome.org/registry
- **Register (API):** `POST https://movehome.org/api/registry/v1/agents/register` with `{"wellKnownURI":"https://your-domain/.well-known/agent-card.json"}`
- **List/search (API):** `GET https://movehome.org/api/registry/v1/agents?location=GBLON&service_type=long_term`

This agent is also listed in the public A2A directory **a2aregistry.org** and the Google Cloud
Agent Registry. Operated by Move Home Organisation CIC · https://movehome.org
