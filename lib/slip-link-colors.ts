type LinkableSlip = { id: string; shelfId: string; createdAt: Date }
type SlipLinks = Readonly<Record<string, readonly string[]>>

export const slipLinkPalette = [
  ["Azzurro", "#0284c7", "#7dd3fc"],
  ["Arancione", "#c2410c", "#fdba74"],
  ["Verde", "#15803d", "#86efac"],
  ["Viola", "#7c3aed", "#c4b5fd"],
  ["Rosa", "#be185d", "#f9a8d4"],
  ["Turchese", "#0f766e", "#5eead4"],
  ["Oro", "#a16207", "#fde047"],
  ["Indaco", "#4338ca", "#a5b4fc"],
  ["Corallo", "#be123c", "#fda4af"],
  ["Lime", "#4d7c0f", "#bef264"],
] as const

export type SlipLinkColor = { paletteIndex: number; cycle: number }

function hashId(id: string) {
  let hash = 2166136261
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
  return hash >>> 0
}

export function getSlipLinkColors(slips: readonly LinkableSlip[], links: SlipLinks) {
  // A shared customer is an address-book relationship, not a shared job.
  const operational = new Set(slips.filter((slip) => slip.shelfId !== "clienti").map((slip) => slip.id))
  const neighbors = new Map<string, Set<string>>()
  for (const [id, peers] of Object.entries(links)) {
    if (!operational.has(id)) continue
    for (const peer of peers) {
      if (peer === id || !operational.has(peer)) continue
      if (!neighbors.has(id)) neighbors.set(id, new Set())
      if (!neighbors.has(peer)) neighbors.set(peer, new Set())
      neighbors.get(id)!.add(peer)
      neighbors.get(peer)!.add(id)
    }
  }
  const ordered = slips.filter((slip) => neighbors.has(slip.id)).sort((a, b) =>
    (a.createdAt.getTime() || 0) - (b.createdAt.getTime() || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const paletteSize = slipLinkPalette.length
  const result = new Map<string, SlipLinkColor>()
  let groupCount = 0
  const used = new Set<number>()
  for (const anchor of ordered) {
    if (result.has(anchor.id)) continue
    if (used.size === paletteSize) used.clear()
    let paletteIndex = hashId(anchor.id) % paletteSize
    while (used.has(paletteIndex)) paletteIndex = (paletteIndex + 1) % paletteSize
    used.add(paletteIndex)
    const color: SlipLinkColor = { paletteIndex, cycle: Math.floor(groupCount++ / paletteSize) }
    const pending = [anchor.id]
    result.set(anchor.id, color)
    while (pending.length) {
      const current = pending.pop()!
      for (const peer of neighbors.get(current) ?? []) {
        if (result.has(peer)) continue
        result.set(peer, color)
        pending.push(peer)
      }
    }
  }
  return result
}
