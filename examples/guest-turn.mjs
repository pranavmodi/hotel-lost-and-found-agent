// Run the seed command from the README before running this example.
import { createLostAndFoundStore, runLostAndFoundTurn } from "hotel-lost-and-found-agent"
import { configure } from "nanosaas/common"
import { MongoClient, setMongoDBClientProvider } from "nanosaas/db"

const uri = process.env.OPENLOOPS_DB_URI ?? "mongodb://127.0.0.1:27017"
const dbName = process.env.OPENLOOPS_DB_NAME ?? "hotel_lost_found_demo"
process.env.OPENLOOPS_DB_URI = uri
process.env.OPENLOOPS_DB_NAME = dbName
configure({ appName: "openloops" })

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 })
setMongoDBClientProvider(() => client)
try {
  const db = await client.db(dbName)
  // An application gets this identity from its verified session.
  const principal = { tenantId: "harbor", userId: "example-guest", role: "guest" }
  const [message = "I lost black headphones in the lobby on 2026-12-07.", chatId] = process.argv.slice(2)
  const result = await runLostAndFoundTurn({
    store: createLostAndFoundStore(db),
    principal,
    message,
    chatId,
    model: { modelProvider: "google", modelName: "gemini-3.5-flash-lite" },
  })
  console.log(result)
} finally {
  await client.close()
}
