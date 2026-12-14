import type { Slip } from "@/lib/store"

export function normalizePhoneNumber(value: string): string {
  let digits = value.replace(/\D/g, "")
  if (digits.startsWith("0039")) digits = digits.slice(4)
  else if (/^\s*\+39/.test(value)) digits = digits.slice(2)
  else if (digits.startsWith("39") && digits.length > 10) digits = digits.slice(2)
  return digits
}

export function isValidPhoneNumber(value: string): boolean {
  const normalized = normalizePhoneNumber(value)
  return normalized.length >= 7 && normalized.length <= 15
}

export function labeledPhoneFromSlip(slip: Slip): string | null {
  const matches = [...slip.content.matchAll(/^\s*(?:telefono|cellulare|recapito)\s*[:=]\s*(.+?)\s*$/gim)]
  if (matches.length !== 1) return null
  const phone = matches[0][1].trim()
  return isValidPhoneNumber(phone) ? normalizePhoneNumber(phone) : null
}
