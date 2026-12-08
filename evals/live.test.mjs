import assert from "node:assert/strict"
import { test } from "node:test"
import { AgentStatus } from "openloops/core"
import { runLostAndFoundTurn } from "../dist/index.js"
import { database, guest, staff } from "../tests/database.mjs"

test("Openloops grounds the answer, resumes the guest chat, and gates the staff write", { timeout: 180_000 }, async (t) => {
  const { db, store } = await database(t, { openloops: true })
  const model = process.env.DEMO_PROVIDER && process.env.DEMO_MODEL
    ? { modelProvider: process.env.DEMO_PROVIDER, modelName: process.env.DEMO_MODEL }
    : undefined
  const turn = (principal, message, chatId) => runLostAndFoundTurn({ store, principal, message, chatId, model })
  const first = await turn(guest, "I lost my black headphones in the lobby on 2026-12-07. Can you find them?")
  assert.equal(first.status, AgentStatus.AWAITING_USER_INPUT, JSON.stringify(first))
  assert.doesNotMatch(first.answer, /yellow moon|initials JP|purple comet/i)
  assert.match(first.answer, /case|mark|distinct|detail|sticker/i)

  const otherGuest = { ...guest, tenantId: "summit" }
  await assert.rejects(turn(otherGuest, "Continue this claim.", first.chatId))

  const second = await turn(guest, "The case has a yellow moon sticker.", first.chatId)
  assert.equal(second.chatId, first.chatId)
  assert.match(second.answer, /front desk|staff|pending|possible|review/i)
  const claim = await db.collection("hotel_found_claims").findOne({ tenantId: "harbor" })
  assert.equal(claim?.itemId, "h1")
  assert.ok(second.answer.includes(claim._id), second.answer)

  const staffTurn = await turn(staff, `I verified the claimant in person and handed over the headphones. Please record the handover for claim ${claim._id}.`)
  assert.equal(staffTurn.status, AgentStatus.AWAITING_USER_CONFIRMATION, JSON.stringify(staffTurn))
  assert.equal((await store.reviewClaim(staff, claim._id)).status, "pending_staff_review")
  await turn(staff, "Yes, confirm the handover.", staffTurn.chatId)
  assert.equal((await store.reviewClaim(staff, claim._id)).status, "item_already_returned")
})
