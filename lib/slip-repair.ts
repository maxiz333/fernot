export const repairShelfId = "riparazioni"
export const repairTitle = "Nuova riparazione"
export const repairLimits = { brand: 90, article: 160, fault: 420 } as const
export type RepairReceipt = { date: string; brand: string; article: string; fault: string }

export function isRepairShelf(shelfId: string | null | undefined, previousShelfIds: readonly string[] = []) {
  return typeof shelfId === "string" && (shelfId === repairShelfId || previousShelfIds.includes(shelfId))
}
export function normalizeReceiptField(value: string, limit: number) {
  return value.trim().replace(/\s+/gu, " ").slice(0, limit)
}

export function wrapReceiptField(value: string, limit: number, columns: number) {
  let remaining = normalizeReceiptField(value, limit)
  const lines: string[] = []
  while (remaining.length > columns) {
    const space = remaining.lastIndexOf(" ", columns)
    const cut = space >= 1 ? space : columns
    lines.push(remaining.slice(0, cut))
    remaining = remaining.slice(cut).trimStart()
  }
  if (remaining) lines.push(remaining)
  return lines.join("\n")
}
