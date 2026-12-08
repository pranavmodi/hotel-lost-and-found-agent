import { randomUUID } from "node:crypto"
import { configure } from "nanosaas/common"
import { MongoClient, setMongoDBClientProvider } from "nanosaas/db"
import { ensureIndexes } from "openloops/db"
import { createLostAndFoundStore } from "../dist/index.js"
import { demoInventory } from "../dist/demo-inventory.js"

export const staff = { tenantId: "harbor", userId: "staff", role: "staff" }
export const guest = { tenantId: "harbor", userId: "guest", role: "guest" }

export async function database(t, { openloops = false } = {}) {
  const uri = process.env.OPENLOOPS_DB_URI ?? "mongodb://127.0.0.1:27017"
  const dbName = `lost_found_test_${randomUUID().replaceAll("-", "")}`
  process.env.OPENLOOPS_DB_URI = uri
  process.env.OPENLOOPS_DB_NAME = dbName
  configure({ appName: "openloops" })
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 })
  setMongoDBClientProvider(() => client)
  const db = await client.db(dbName)
  t.after(async () => {
    try {
      await db.dropDatabase()
    } finally {
      await client.close()
    }
  })
  const store = createLostAndFoundStore(db)
  await store.ensureIndexes()
  if (openloops) await ensureIndexes(db)
  for (const { tenantId, ...item } of demoInventory) {
    await store.addFoundItem({ ...staff, tenantId }, item)
  }
  return { db, store }
}
