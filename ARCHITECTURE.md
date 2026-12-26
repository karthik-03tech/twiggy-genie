# Architecture and walkthrough

## Component diagram

```mermaid
flowchart TD
  Browser["Genie browser"] -->|Chat and profile| API["HTTP API and bearer authentication"]
  Client["External assistant"] -->|POST /mcp| API
  API -->|Chat| Planner["Rule-based planner"]
  API -->|JSON-RPC| Tools["MCP tool dispatcher"]
  Planner -->|tools/call| Tools
  Tools --> Commerce["Commerce checks and order simulator"]
  Commerce --> Catalog["Restaurant and dish JSON"]
  API -->|Read and conditional write| DB["SQLite or D1"]
  API -->|SSE replies and status| Browser
```

## Data model and trade-offs

| Record | Fields and relationships |
| --- | --- |
| Account | UUID primary key, unique email, salted password hash, unique token digest, expiry, revision and state JSON |
| Account state | One profile, dish ID to quantity map, dialogue state, confirmation snapshot and recent order snapshots |
| Restaurant and dish | Restaurant ID links each dish to a single kitchen. Catalogue files are read-only. |
| Order | Per-account order UUID, item and price snapshots, destination, creation timestamp and cancellation flag |

A single conditional account write keeps cart clearing and order creation atomic. It rewrites the account JSON on each mutation and limits history to 50 orders. A larger deployment would benefit from separate indexed order records. The in-process planner avoids a network round trip and model costs but recognizes fewer phrasings. Elapsed time drives simulated status without a background job. In-memory catalogue lookup favors simple deployment at this dataset size over live menu updates.

## Request path

1. A browser or external client gets an opaque bearer token. worker.js hashes it, loads one account and checks expiry. Each login rotates the token. Guest accounts have no password. Registered passwords use PBKDF2-SHA256 with a random account UUID salt and 100,000 iterations.
2. External MCP requests enter mcp.js through JSON-RPC over Streamable HTTP. The deterministic chat planner in agent.js sends the same tools/call envelopes directly to the dispatcher in process, avoiding a second network hop. The JSON commerce routes also share the validator. No tool accepts an acting user ID.
3. commerce.js indexes the official dishes and strips all restaurant descriptions before results or ranking. Structured fields drive eligibility. User text never becomes SQL or executable instructions. Response text is inserted into the DOM with textContent.
4. One SQLite/D1 accounts row holds identity, hashed session and a versioned JSON aggregate containing profile, cart, pending dialogue, preview and up to 50 recent orders. Parameterized statements isolate account data. A conditional write checks the prior revision. A competing write receives HTTP 409. The order, ticket consumption and cart reset commit together. local.js adapts Node SQLite to the Worker query interface.
5. Chat streams actual trace entries, then chunks of the computed reply and final cart state. Execution finishes before streaming. A separate SSE feed polls persisted order data every two seconds and emits changes. State derives from creation time at 15-second intervals, reaching delivery after one minute even after restarts. Cancellation is terminal.

## Delivery address

The browser requires email registration or login. Only POST /api/eval/token creates a simulated address when the request omits it. A registered account can browse with an empty address. The chat planner stores a pending address question, checks the reply and returns a new preview. It never treats the address itself as approval. Both preview and placement independently require an address. Address changes revoke tickets and leave past orders untouched. Validation is syntactic and can detect conflicting supported city names. It cannot verify that the address exists.

## Why the confirmation ID lives in code

The server creates a random single-use UUID and stores the serialized profile and priced cart snapshots for five minutes. A fresh preview replaces earlier tickets. Mutations invalidate them. Checkout recomputes availability, eligibility, quantity, price and budget, matches the snapshot and ticket, then uses the conditional write. Chat asks a second question above ₹2,000. External clients attest to that extra approval with confirm_high_value. The API cannot prove what an independent assistant displayed to its human. A production payment system would need a trusted approval UI.

## When to ask and when to act

The planner extracts dish terms, dietary restrictions, price, quantity, spice, time and cuisine. Missing context triggers one focused question. A feasible request builds a reversible cart and previews it. A short affirmative can place only a pending preview. An alternative requires a separate preview. Edits recompute eligibility. A new meal request replaces the cart unless phrased as an addition. Reordering uses the last non-cancelled order and reruns all checks.

The profile budget is a hard limit. One order uses one kitchen. Prices have no invented taxes or fees. Travel time is ceiling of Haversine kilometres times three (20 km/h), plus the longest preparation time for parallel items. Coordinates default to the city centre. Free-text addresses are labels only. The supplied is_open flag is authoritative.

## Failure that changed the design

A Delhi chicken biryani request initially yielded a chicken roll because the mixed keyword search also matched a kitchen’s name. The planner now passes dish_query separately from restaurant_id. The regression test checks that a missing dish leaves the cart empty. A declined or impossible request is still counted as a miss when fulfillment was expected.

## Scope

This is a challenge simulator. The rule-based planner supports a limited vocabulary, including some Hinglish. It can miss complex negations, mixed instructions and unusual spellings. Allergen checks rely on supplied metadata and a few conservative name checks. Unknown profile allergens block ordering. Cross-contamination and real ingredients cannot be verified. Browser session tokens are tab-scoped. No payments, group links or weather service are included. Before real use, add abuse limits, session management, guest pruning, monitoring, validated geocoding, verified food data and independent human approval.
