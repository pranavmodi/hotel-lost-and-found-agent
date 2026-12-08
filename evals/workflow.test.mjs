import assert from "node:assert/strict"
import { test } from "node:test"
import { chatOwner, createTools } from "../dist/agent.js"
import { database, guest, staff } from "./database.mjs"

test("isolates inventory, claims, chats, and staff writes", async (t) => {
  const { store } = await database(t)
  const otherGuest = { ...guest, tenantId: "summit" }
  const otherStaff = { ...staff, tenantId: "summit" }
  assert.notEqual(chatOwner(guest), chatOwner(otherGuest))
  assert.notEqual(chatOwner(guest), chatOwner({ ...guest, role: "staff" }))
  const query = "black headphones in the lobby"
  const date = "2026-12-07"
  assert.deepEqual(await store.search(guest, query, date), {
    candidateCount: 2, nextStep: "ask_for_distinctive_detail",
  })
  assert.equal((await store.search(otherGuest, query, date)).candidateCount, 1)
  assert.equal((await store.submitClaim(otherGuest, query, "yellow moon sticker", date)).status, "unverified")

  const [, submit] = createTools(store, guest, "They are black.")
  assert.ok(submit.validate({ query, tenantId: "summit" }).length)
  const fabricated = await submit.run({ query, foundDate: date, message: "yellow moon sticker" })
  assert.equal(fabricated.data.status, "unverified")
  assert.equal(createTools(store, guest, "").some((tool) => tool.name === "mark_returned"), false)
  assert.equal(createTools(store, staff, "").find((tool) => tool.name === "mark_returned").destructive, true)

  const original = await store.submitClaim(guest, query, "yellow moon sticker", date)
  assert.equal(original.status, "pending_staff_review")
  assert.deepEqual(await store.submitClaim(guest, query, "yellow moon sticker", date), original)
  assert.equal((await store.reviewClaim(otherStaff, original.claimId)).status, "not_found")
  assert.equal((await store.markReturned(otherStaff, original.claimId)).status, "not_found")
  await assert.rejects(store.markReturned(guest, original.claimId), /Staff access/)

  const competing = await store.submitClaim({ ...guest, userId: "guest-2" }, query, "yellow moon sticker", date)
  const results = await Promise.all([
    store.markReturned(staff, original.claimId),
    store.markReturned(staff, competing.claimId),
  ])
  assert.deepEqual(results.map((result) => result.status).sort(), ["item_already_returned", "returned"])
  const winner = results.find((result) => result.status === "returned")
  assert.deepEqual(await store.markReturned(staff, winner.claimId), winner)
  assert.equal((await store.search(guest, query, date)).candidateCount, 1)
  assert.equal((await store.search(otherGuest, query, date)).candidateCount, 1)
})
