function internationalWhatsAppNumber(value: string) {
  const cleaned = value.trim().replace(/[\s\u00a0().-]/g, "")
  if (/^\+[1-9]\d{6,14}$/.test(cleaned)) return cleaned.slice(1)
  if (/^00[1-9]\d{6,14}$/.test(cleaned)) return cleaned.slice(2)
  // Fernot stores Italian numbers without +39, including the zero of landlines.
  const italian = /^(?:0\d{5,10}|3\d{8,9})$/
  if (italian.test(cleaned)) return "39" + cleaned
  if (cleaned.startsWith("39") && italian.test(cleaned.slice(2))) return cleaned
  return ""
}

export function whatsappDraftUrl(title: string, note: string, phone: string) {
  const recipient = internationalWhatsAppNumber(phone)
  const message = [title.trim(), note.trim()].filter(Boolean).join("\n\n")
  // Only the user's click navigates to this link. It opens a draft, not a send.
  const encoded = encodeURIComponent(message.toWellFormed())
  return "https://wa.me/" + recipient + "?text=" + encoded
}
