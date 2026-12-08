import { createHash } from "node:crypto"
import type { Db } from "nanosaas/db"
import { guestContext, matchingItem, rankCandidates, type FoundItem } from "./retrieval.js"

export interface Principal {
  readonly tenantId: string
  readonly userId: string
  readonly role: "guest" | "staff"
}

interface Claim {
  _id: string
  tenantId: string
  guestId: string
  itemId: string
  createdAt: Date
}

export function createLostAndFoundStore(db: Db) {
  const items = db.collection<FoundItem>("hotel_found_items")
  const claims = db.collection<Claim>("hotel_found_claims")

  async function retrieve(tenantId: string, query: string, foundDate?: string) {
    const inventory = await items.find({
      tenantId,
      returned: { $exists: false },
      ...(foundDate ? { foundDate } : {}),
    }).toArray()
    return rankCandidates(inventory, tenantId, query, foundDate)
  }

  async function getClaimItem(principal: Principal, claimId: string) {
    if (principal.role !== "staff") throw new Error("Staff access required")
    const claim = await claims.findOne({ tenantId: principal.tenantId, _id: claimId })
    if (!claim) return null
    const item = await items.findOne({ tenantId: principal.tenantId, itemId: claim.itemId })
    return item ? { claim, item } : null
  }

  return {
    async ensureIndexes() {
      await items.createIndex({ tenantId: 1, itemId: 1 }, { unique: true })
      await items.createIndex({ tenantId: 1, foundDate: 1 })
    },
    async addFoundItem(principal: Principal, item: Omit<FoundItem, "tenantId" | "returned">) {
      if (principal.role !== "staff") throw new Error("Staff access required")
      await items.updateOne(
        { tenantId: principal.tenantId, itemId: item.itemId },
        { $setOnInsert: { ...item, tenantId: principal.tenantId } },
        { upsert: true },
      )
    },
    async search(principal: Principal, query: string, foundDate?: string) {
      return guestContext(await retrieve(principal.tenantId, query, foundDate))
    },
    async submitClaim(principal: Principal, query: string, message: string, foundDate?: string) {
      if (principal.role !== "guest") throw new Error("Guest access required")
      const item = matchingItem(await retrieve(principal.tenantId, query, foundDate), message)
      if (!item) return { status: "unverified" as const }
      const claimId = createHash("sha256")
        .update(JSON.stringify([principal.tenantId, principal.userId, item.itemId]))
        .digest("hex").slice(0, 24)
      await claims.updateOne(
        { _id: claimId, tenantId: principal.tenantId },
        { $setOnInsert: { guestId: principal.userId, itemId: item.itemId, createdAt: new Date() } },
        { upsert: true },
      )
      return { status: "pending_staff_review" as const, claimId }
    },
    async reviewClaim(principal: Principal, claimId: string) {
      const record = await getClaimItem(principal, claimId)
      if (!record) return { status: "not_found" as const }
      const { claim, item } = record
      return {
        status: item.returned ? "item_already_returned" as const : "pending_staff_review" as const,
        claimId: claim._id,
        category: item.category,
        color: item.color,
        foundDate: item.foundDate,
      }
    },
    async markReturned(principal: Principal, claimId: string) {
      const record = await getClaimItem(principal, claimId)
      if (!record) return { status: "not_found" as const }
      const filter = { tenantId: principal.tenantId, itemId: record.item.itemId }
      const result = await items.updateOne(
        { ...filter, returned: { $exists: false } },
        { $set: { returned: { claimId, staffId: principal.userId, at: new Date() } } },
      )
      if (result.modifiedCount === 1) return { status: "returned" as const, claimId }
      const item = await items.findOne(filter)
      if (item?.returned?.claimId === claimId) return { status: "returned" as const, claimId }
      return { status: "item_already_returned" as const }
    },
  }
}

export type LostAndFoundStore = ReturnType<typeof createLostAndFoundStore>
