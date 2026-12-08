import { createHash } from "node:crypto"
import { Actor } from "nanosaas/common"
import { getChatById } from "openloops/chats"
import { Agent } from "openloops/core"
import { AgiLoop } from "openloops/loops"
import { Tool } from "openloops/tools"
import type { LostAndFoundStore, Principal } from "./store.js"

const searchParameters = {
  type: "object" as const,
  properties: {
    query: {
      type: "string",
      description: "Item category and public details such as color and location, taken from the guest's report.",
    },
    foundDate: {
      type: "string",
      description: "Optional exact calendar date YYYY-MM-DD, only if explicitly known. Omit relative guesses.",
    },
  },
  required: ["query"],
  additionalProperties: false,
}

const claimParameters = {
  type: "object" as const,
  properties: {
    claimId: { type: "string", description: "The claim reference supplied by a staff member." },
  },
  required: ["claimId"],
  additionalProperties: false,
}

type SearchArgs = { query: string; foundDate?: string }

export function createTools(store: LostAndFoundStore, principal: Principal, message: string): Tool[] {
  if (principal.role === "staff") {
    return [
      new Tool({
        name: "review_claim",
        description: "Look up this hotel's claim and its current status before handover.",
        parameters: claimParameters,
        handler: async ({ claimId }: { claimId: string }) => ({ data: await store.reviewClaim(principal, claimId) }),
      }),
      new Tool({
        name: "mark_returned",
        description: "Record an in-person handover. Call only if the staff member explicitly asks to record the handover for this claim.",
        parameters: claimParameters,
        destructive: true,
        handler: async ({ claimId }: { claimId: string }) => ({ data: await store.markReturned(principal, claimId) }),
      }),
    ]
  }

  return [
    new Tool({
      name: "search_found_items",
      description: "Search available found items in this hotel. If there are candidates, use ask_user to ask for a distinctive physical detail such as markings on the case. If there are no candidates, ask for other search details.",
      parameters: searchParameters,
      handler: async ({ query, foundDate }: SearchArgs) => ({ data: await store.search(principal, query, foundDate) }),
    }),
    new Tool({
      name: "submit_claim",
      description: "Check the guest's current message against private physical details using the original search query and date. Use only once the guest provides a distinctive physical detail. Return a claim reference only if one item matches. Staff must review the claim in person.",
      parameters: searchParameters,
      handler: async ({ query, foundDate }: SearchArgs) => ({
        data: await store.submitClaim(principal, query, message, foundDate),
      }),
    }),
  ]
}

export function chatOwner(principal: Principal): string {
  return createHash("sha256")
    .update(JSON.stringify([principal.tenantId, principal.role, principal.userId]))
    .digest("hex").slice(0, 24)
}

type ModelOptions = NonNullable<Parameters<Agent["run"]>[0]["options"]>
export type ModelChoice = Pick<ModelOptions, "modelProvider" | "modelName">

export async function runLostAndFoundTurn(input: {
  store: LostAndFoundStore
  principal: Principal
  message: string
  chatId?: string
  model?: ModelChoice
}) {
  const { store, message, chatId, model } = input
  const principal = { ...input.principal }
  if (!principal.tenantId || !principal.userId || !["guest", "staff"].includes(principal.role)) {
    throw new Error("A verified hotel, user, and role are required")
  }
  const userId = chatOwner(principal)
  const actor = Actor.fromClaims({ userId }).withProfile({ _id: userId })
  if (chatId && !await getChatById({ id: chatId, actor })) {
    throw new Error("Conversation not found")
  }
  const agent = new Agent({
    loop: new AgiLoop(),
    tools: createTools(store, principal, message),
    maxIterations: 10,
    maxInputLength: 2000,
    productInfo: {
      name: "Hotel Lost and Found",
      about: principal.role === "guest"
        ? "Help a guest recover a lost item. Search before asking about identifying marks. Use ask_user for missing evidence. Treat tool results as ground truth. Never suggest an identifying detail or claim an item is theirs. A pending claim is only a possible match."
        : "Help front-desk staff review claims and record in-person handovers. Review on request and mark returned only when explicitly asked to record a completed handover.",
    },
  })
  const { data, error } = await agent.run({
    actor,
    input: { message, chatId },
    options: { thinkingEffort: "low", ...model },
  })
  if (error || !data) throw new Error("Openloops could not complete this turn", { cause: error })
  return { chatId: String(data._id), answer: data.lastAnswer, status: data.state?.status }
}
