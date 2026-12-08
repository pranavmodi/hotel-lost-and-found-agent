# Hotel Lost and Found

An embeddable TypeScript agent for a hotel front desk. A guest describes a missing item, answers a follow-up about a distinctive feature, and gets a claim reference if the description matches. Staff can look up the claim and record a handover after confirming it.

The hotel inventory is the retrieval corpus. Search filters by hotel and availability, optionally filters by exact date, then ranks up to five candidates by an item-category alias, location, and color. The guest-facing Openloops tools pass the model a candidate count, a generic next step, or a claim status and reference. The app checks the guest's actual message against private inventory records. Those records never enter the model context.

## Try the demo

Use Node.js 22.14 or newer, MongoDB, and an Openloops-supported model API key.

```sh
npm install -g hotel-lost-and-found-agent
export OPENLOOPS_DB_URI=mongodb://127.0.0.1:27017
export DEMO_PROVIDER=google DEMO_MODEL=gemini-3.5-flash-lite
# Set GEMINI_API_KEY in your shell or secret manager.
hotel-lost-and-found seed
hotel-lost-and-found guest 'I lost black headphones in the lobby on 2026-12-07.'
```

Each command runs in a fresh process. Copy `chatId` from the first response to resume the guest conversation. The seeded Harbor hotel has two plausible matches for this search.

```sh
hotel-lost-and-found guest --chat "$GUEST_CHAT_ID" 'My case has a yellow moon sticker.'
hotel-lost-and-found staff "I verified the claimant in person and handed over the headphones. Record the handover for claim $CLAIM_ID."
hotel-lost-and-found staff --chat "$STAFF_CHAT_ID" 'Yes, confirm the handover.'
```

Set each placeholder variable to the value printed by the previous command. Repeat the first search with `--hotel summit` to try a second hotel whose inventory includes a similar pair. Its guest identity cannot open the Harbor chat. To run from a checkout, use `npm ci && npm run build`, then substitute `npm run demo --` for the executable.

Demo identities are predefined for local use. In an application, create a `Principal` from your verified hotel membership and user session. The caller should supply that identity server-side.

## Embed the agent

```ts
import { createLostAndFoundStore, runLostAndFoundTurn } from "hotel-lost-and-found-agent"

const store = createLostAndFoundStore(db)
const result = await runLostAndFoundTurn({ store, principal, message, chatId })
```

Configure Openloops once with `configure({ appName: "openloops" })` from `nanosaas/common`. Pass a MongoDB `Db` to the store and call the store's `ensureIndexes()` and Openloops' `ensureIndexes(db)` during setup. `addFoundItem` is a staff-only insertion method. Use `result.chatId` for subsequent messages and render `result.answer` together with `result.status`.

Openloops supplies the agent loop, tool schema checks, persisted chats and traces, follow-up questions, and confirmation for the destructive staff tool. This package supplies the inventory and claims, retrieval and proof checks, role-specific tools, and an atomic MongoDB handover update. Every inventory and claim query is scoped by hotel. Openloops chat ownership derives from the hotel, role, and user together, so one user can belong to multiple hotels with independent conversations.

The demo uses a bounded lexical retriever and normalized phrase matching over synthetic records. A match opens a staff review. Staff confirm ownership at the desk and record the physical handover. The sample corpus is small enough to rank in memory after the tenant filter.

## Run the evals

| Command | What it covers |
| --- | --- |
| `npm test` | Compiles TypeScript and runs the offline RAG evals for ranking, abstention, identifying-detail redaction, and exclusions. The synthetic dataset reports Recall@2 and mean reciprocal rank. |
| `npm run test:integration` | Uses local MongoDB to verify guest and staff permissions, reused item IDs across hotels, fabricated evidence, claim replay, and competing handovers. |
| `npm run eval:live` | Uses MongoDB and a model API to check the actual Openloops follow-up, resumed conversation, grounded no-match response, tenant isolation, and both declining and approving a handover. |

For the live eval, set the same model configuration as the CLI. The MongoDB tests create and drop fresh databases with unique names on the configured server. GitHub Actions runs the offline and integration suites before publishing to npm with provenance.

The public interfaces are exported from the package root. With the demo inventory seeded and a Gemini key configured, run `node examples/guest-turn.mjs` for an example that calls the library directly. The [Openloops integration guide](https://github.com/jbarcosdev/openloops/blob/main/docs/integration-guide.md) describes setup for the underlying runtime.
