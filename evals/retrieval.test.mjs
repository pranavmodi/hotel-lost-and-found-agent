import assert from "node:assert/strict"
import { test } from "node:test"
import { demoInventory } from "../dist/demo-inventory.js"
import { guestContext, matchingItem, rankCandidates } from "../dist/retrieval.js"

const cases = [
  { query: "two black earphones near the lobby", relevant: ["h1", "h2"] },
  { query: "My white AirPods near the gym", relevant: ["h3"] },
  { query: "I left a blue parasol by the front desk", relevant: ["h4"] },
  { query: "a green thermos at the pool", relevant: ["h5"] },
  { query: "brown billfold in the restaurant", relevant: ["h6"] },
  { query: "headphones found on December 6", date: "2026-12-06", relevant: ["h3"], exact: true },
  { query: "sunglasses in the lobby", tenant: "summit", relevant: ["s2"], exact: true },
  { query: "black headphones in the lobby", tenant: "summit", relevant: ["h1"], exact: true },
  { query: "sunglasses in the lobby", relevant: [], exact: true },
  { query: "my passport", relevant: [], exact: true },
  { query: "umbrella", date: "2026-12-06", relevant: [], exact: true },
]

test("retrieval benchmark: top-2 recall, reciprocal rank, and abstention", (t) => {
  let recall = 0
  let reciprocalRank = 0
  let positives = 0
  for (const { query, date, tenant = "harbor", relevant, exact } of cases) {
    const candidates = rankCandidates(demoInventory, tenant, query, date)
    assert.ok(candidates.every((item) => item.tenantId === tenant), query)
    const ids = candidates.map(({ itemId }) => itemId)
    if (exact) assert.deepEqual(ids, relevant, query)
    if (!relevant.length) continue
    const hits = relevant.filter((id) => ids.slice(0, 2).includes(id))
    assert.deepEqual(hits, relevant, query)
    const first = ids.findIndex((id) => relevant.includes(id))
    recall += hits.length / relevant.length
    reciprocalRank += first === -1 ? 0 : 1 / (first + 1)
    positives++
  }
  assert.equal(recall / positives, 1)
  assert.equal(reciprocalRank / positives, 1)
  t.diagnostic(`Recall@2 1.00, MRR 1.00 across ${positives} positive queries. Three empty-result cases passed.`)
})

test("the guest model receives only a count and a generic next step", () => {
  const candidates = rankCandidates(demoInventory, "harbor", "black headphones lobby", "2026-12-07")
  assert.deepEqual(guestContext(candidates), { candidateCount: 2, nextStep: "ask_for_distinctive_detail" })
  assert.equal(matchingItem(candidates, "It has a YELLOW moon-sticker.")?.itemId, "h1")
  for (const guess of ["black", "moon", "purple comet sticker", "yellow moon stickering",
    "yellow moon sticker or engraved initials JP"]) {
    assert.equal(matchingItem(candidates, guess), undefined, guess)
  }
})

test("a returned item is excluded before ranking", () => {
  const inventory = demoInventory.map((item) => item.tenantId === "harbor" && item.itemId === "h1"
    ? { ...item, returned: { claimId: "claim", staffId: "staff", at: new Date(0) } }
    : item)
  const candidates = rankCandidates(inventory, "harbor", "headphones lobby", "2026-12-07")
  assert.deepEqual(candidates.map((item) => item.itemId), ["h2"])
})
