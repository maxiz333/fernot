import { isValidPhoneNumber } from "@/lib/contact-utils"

export interface SlipNoteHints {
  dueDate?: string
  ambiguousDate: boolean
  requestedQuantity?: number
  ambiguousQuantity: boolean
  name?: string
  phone?: string
  ambiguousContact: boolean
}

const datePattern = /\b(?:([0-3]?\d)[/.\-]([01]?\d)[/.\-](\d{4})|(\d{4})-(\d{2})-(\d{2}))\b/g
const dateContext = /\b(scadenza|data\s+prevista|consegna\s+prevista|previsto\s+per|proposta\s+per|proposto\s+per)\b/i
const quantityGlobalPattern = /^[ \t]*(?:quantit[aà]|q\.?[ \t]*ta\.?|pezzi(?:[ \t]+richiesti)?|richiesti)[ \t]*[:=][ \t]*(\d+)\b[ \t]*$/gim

function includesDate(text: string): boolean {
  datePattern.lastIndex = 0
  const found = datePattern.test(text)
  datePattern.lastIndex = 0
  return found
}

function localDateKey(year: number, month: number, day: number): string | undefined {
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined
  return [year, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-")
}

function labeledValues(text: string, labels: string[]): string[] {
  const escaped = labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")
  // Restrict whitespace around the label to the current line: \s also includes
  // newlines and could treat the next field label as the value of a blank one.
  const pattern = new RegExp(`^[ \\t]*(?:${escaped})[ \\t]*[:=][ \\t]*(.+?)[ \\t]*$`, "gim")
  return [...text.matchAll(pattern)].map((match) => match[1].trim()).filter(Boolean)
}

export function parseSlipNoteHints(content: string): SlipNoteHints {
  const allDates = [...content.matchAll(datePattern)]
  const contextualDateLines = content.split(/\r?\n/).filter((line) => dateContext.test(line) && includesDate(line))
  let dueDate: string | undefined
  if (allDates.length === 1 && contextualDateLines.length === 1) {
    const match = allDates[0]
    const day = Number(match[1] ?? match[6])
    const month = Number(match[2] ?? match[5])
    const year = Number(match[3] ?? match[4])
    dueDate = localDateKey(year, month, day)
  }
  const hasContextualDate = content.split(/\r?\n/).some((line) => dateContext.test(line))
  const ambiguousDate = hasContextualDate && (allDates.length > 1 || contextualDateLines.length > 1 || (allDates.length === 1 && !dueDate))

  const quantities = [...content.matchAll(quantityGlobalPattern)].map((match) => Number(match[1]))
  let requestedQuantity: number | undefined
  if (quantities.length === 1 && Number.isSafeInteger(quantities[0])) requestedQuantity = quantities[0]
  const ambiguousQuantity = quantities.length > 1

  const names = labeledValues(content, ["Cliente", "Nome", "Nome e cognome"])
  const phones = labeledValues(content, ["Telefono", "Cellulare", "Recapito"])
  const name = names.length === 1 && !/^\d+$/.test(names[0]) ? names[0] : undefined
  const phone = phones.length === 1 && isValidPhoneNumber(phones[0]) ? phones[0] : undefined
  const ambiguousContact = names.length > 1 || (names.length === 1 && !name) || phones.length > 1 || (phones.length === 1 && !phone)

  return { dueDate, ambiguousDate, requestedQuantity, ambiguousQuantity, name, phone, ambiguousContact }
}
