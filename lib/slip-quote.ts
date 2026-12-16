export type QuoteLine = { id: string; article: string; quantity: string; unitPrice: string; totalOverride: string }
export const quoteMaxRows = 250
export const quoteHeaders = ["Articoli", "Quantità", "Prezzo unitario", "Totale"]
export const companyPrintLines = [
  "RATTAZZI s.r.l.",
  "Ferramenta · Agricoltura · Giardinaggio · Enologia · Edilizia · Riscaldamento · Fai da te",
  "Via Ettore Piazza, 10 · 28064 Carpignano Sesia (NO)",
  "Tel. 0321 825145 · P. IVA / C. F. 00029360039",
  "info@rattazzi.it · www.rattazzi.it",
]
export const newQuoteLine = (id: string): QuoteLine => ({ id, article: "", quantity: "", unitPrice: "", totalOverride: "" })
export function readQuoteLines(raw: unknown): QuoteLine[] {
  if (typeof raw !== "string" || !raw || raw.length > 600_000) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const ids = new Set<string>()
    return parsed.slice(0, quoteMaxRows).flatMap((record) => {
      if (!record || typeof record.id !== "string" || !record.id || ids.has(record.id)) return []
      ids.add(record.id)
      return [{ id: record.id.slice(0, 100),
        article: typeof record.article === "string" ? record.article.slice(0, 500) : "",
        quantity: typeof record.quantity === "string" ? record.quantity.slice(0, 16) : "",
        unitPrice: typeof record.unitPrice === "string" ? record.unitPrice.slice(0, 16) : "",
        totalOverride: typeof record.totalOverride === "string" ? record.totalOverride.slice(0, 16) : "",
      }]
    })
  } catch { return [] }
}

function toScaled(value: string, digits: number): number | null {
  const clean = value.trim().replace(/,/, ".")
  if (!new RegExp(`^\\d{1,7}(?:\\.\\d{0,${digits}})?$`).test(clean)) return null
  const [whole, fraction = ""] = clean.split(".")
  return Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, "0"))
}

export function quoteTotalCents(line: QuoteLine): number | null {
  if (line.totalOverride.trim()) return toScaled(line.totalOverride, 2)
  const quantity = toScaled(line.quantity, 3)
  const price = toScaled(line.unitPrice, 2)
  if (quantity === null || price === null) return null
  const cents = (BigInt(quantity) * BigInt(price) + BigInt(500)) / BigInt(1000)
  return cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : null
}

const amountFormat = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const quoteAmount = (cents: number | null) => cents === null ? "" : amountFormat.format(cents / 100)
export const quoteTotalInput = (line: QuoteLine) => {
  const total = quoteTotalCents({ ...line, totalOverride: "" })
  return total === null ? "" : (total / 100).toFixed(2).replace(".", ",")
}

export function quoteLinePrintCells(line: QuoteLine): string[] {
  return [line.article.trim(), line.quantity.trim(), quoteAmount(toScaled(line.unitPrice, 2)), quoteAmount(quoteTotalCents(line))]
}
export function filledQuoteLines(lines: QuoteLine[]): QuoteLine[] {
  return lines.filter((line) => [line.article, line.quantity, line.unitPrice, line.totalOverride].some((value) => value.trim()))
}
export const printQuoteDate = (date: Date) => Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric" }).format(date) : ""


// Same vector artwork for the A4 PDF and the browser print fallback.
const quoteNavy = "#233547"
export const quoteBandWidth = 559
export const quoteBandHeight = 12
export const quoteBand = [
  { color: quoteNavy, points: [[0, 0], [278, 0], [267, 10], [0, 10]] },
  { color: quoteNavy, points: [[282, 1], [quoteBandWidth, 1], [quoteBandWidth, 3], [280, 3]] },
  { color: "#eac819", points: [[278, 5], [quoteBandWidth, 5], [quoteBandWidth, 10], [272, 10]] },
]
