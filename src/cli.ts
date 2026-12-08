#!/usr/bin/env node
import { parseArgs } from "node:util"
import { configure } from "nanosaas/common"
import { MongoClient, setMongoDBClientProvider } from "nanosaas/db"
import { ensureIndexes } from "openloops/db"
import { runLostAndFoundTurn, type ModelChoice } from "./agent.js"
import { createLostAndFoundStore, type Principal } from "./store.js"
import { demoInventory } from "./demo-inventory.js"

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      chat: { type: "string" },
      hotel: { type: "string", default: "harbor" },
      help: { type: "boolean" },
    },
  })
  if (values.help || !positionals.length) {
    console.log("hotel-lost-and-found seed | guest <message> | staff <message> [--chat <id>] [--hotel harbor|summit]")
    return
  }
  const [command, message] = positionals
  if (positionals.length > 2 || !["harbor", "summit"].includes(values.hotel)) throw new Error("Invalid demo arguments")
  if (command !== "seed" && ((command !== "guest" && command !== "staff") || !message)) {
    throw new Error("Use seed, guest <message>, or staff <message>")
  }
  const uri = process.env.OPENLOOPS_DB_URI ?? "mongodb://127.0.0.1:27017"
  process.env.OPENLOOPS_DB_NAME ??= "hotel_lost_found_demo"
  process.env.OPENLOOPS_DB_URI = uri
  configure({ appName: "openloops" })
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 })
  setMongoDBClientProvider(() => client)
  try {
    const db = await client.db(process.env.OPENLOOPS_DB_NAME)
    const store = createLostAndFoundStore(db)
    if (command === "seed") {
      await store.ensureIndexes()
      await ensureIndexes(db)
      for (const { tenantId, ...item } of demoInventory) {
        await store.addFoundItem({ tenantId, userId: "demo-staff", role: "staff" }, item)
      }
      console.log("Seeded fictional inventory for harbor and summit.")
      return
    }
    const role = command as Principal["role"]
    const modelName = process.env.DEMO_MODEL
    const modelProvider = process.env.DEMO_PROVIDER as ModelChoice["modelProvider"]
    if (Boolean(modelProvider) !== Boolean(modelName)) throw new Error("Set both DEMO_PROVIDER and DEMO_MODEL")
    const result = await runLostAndFoundTurn({
      principal: { tenantId: values.hotel, userId: `demo-${role}`, role },
      store,
      message,
      chatId: values.chat,
      model: modelProvider && modelName ? { modelProvider, modelName } : undefined,
    })
    console.log(JSON.stringify(result, null, 2))
  } finally {
    await client.close()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
