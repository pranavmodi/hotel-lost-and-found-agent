const categoryWords = {
  headphones: ["headphones", "headphone", "earbuds", "airpods", "earphones", "headset"],
  umbrella: ["umbrella", "umbrellas", "parasol"],
  wallet: ["wallet", "wallets", "billfold", "purse"],
  bottle: ["bottle", "bottles", "flask", "thermos"],
  glasses: ["glasses", "sunglasses", "spectacles", "eyeglasses"],
} as const

export type Category = keyof typeof categoryWords

export interface FoundItem {
  tenantId: string
  itemId: string
  category: Category
  color: string
  location: string
  foundDate: string
  identifyingDetail: string
  returned?: {
    claimId: string
    staffId: string
    at: Date
  }
}

function words(text: string): string[] {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}

export function rankCandidates(
  items: readonly FoundItem[],
  tenantId: string,
  query: string,
  foundDate?: string,
): FoundItem[] {
  const terms = new Set(words(query))
  return items.flatMap((item) => {
    if (item.tenantId !== tenantId || item.returned || (foundDate && item.foundDate !== foundDate)) return []
    if (!categoryWords[item.category].some((word) => terms.has(word))) return []
    const locationScore = words(item.location).filter((word) => terms.has(word)).length * 2
    const colorScore = words(item.color).filter((word) => terms.has(word)).length
    return [{ item, score: locationScore + colorScore }]
  })
    .sort((a, b) => b.score - a.score ||
      b.item.foundDate.localeCompare(a.item.foundDate) ||
      a.item.itemId.localeCompare(b.item.itemId))
    .slice(0, 5)
    .map(({ item }) => item)
}

export function matchingItem(candidates: readonly FoundItem[], guestMessage: string): FoundItem | undefined {
  const reply = ` ${words(guestMessage).join(" ")} `
  const matches = candidates.filter((item) => {
    const detail = words(item.identifyingDetail)
    return detail.length >= 2 && reply.includes(` ${detail.join(" ")} `)
  })
  return matches.length === 1 ? matches[0] : undefined
}

export function guestContext(candidates: readonly FoundItem[]) {
  return {
    candidateCount: candidates.length,
    nextStep: candidates.length ? "ask_for_distinctive_detail" : "ask_for_more_search_details",
  }
}
