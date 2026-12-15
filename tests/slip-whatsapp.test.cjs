const assert = require("node:assert/strict")
const test = require("node:test")
const { whatsappDraftUrl } = require("../lib/slip-whatsapp.ts")

for (const [phone, recipient] of [
  ["340 123 4567", "393401234567"],
  ["+39 (02) 1234567", "39021234567"],
  ["0039-02-1234567", "39021234567"],
  ["+33 6 12 34 56 78", "33612345678"],
  ["393401234567", "393401234567"],
  ["3401234567 / 3481234567", ""],
  ["", ""],
]) {
  test("WhatsApp draft, international format: " + (phone || "no recipient"), () => {
    const draft = new URL(whatsappDraftUrl("Preventivo 62 & prova", "• Caffè € 10,20\n30% + IVA", phone))
    assert.equal(draft.origin, "https://wa.me")
    assert.equal(draft.pathname, "/" + recipient)
    assert.equal(draft.searchParams.get("text"), "Preventivo 62 & prova\n\n• Caffè € 10,20\n30% + IVA")
  })
}
