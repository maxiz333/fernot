const assert = require("node:assert/strict")
const test = require("node:test")
const { getSlipListEdit } = require("../lib/slip-list-edit.ts")

for (const [input, expected] of [
  ["Quantità: 5|\nNote:", "Quantità: 5\n• |\nNote:"],
  ["Quantità:|", "Quantità:\n• |"],
  ["Q.tà: 3|", "Q.tà: 3\n• |"],
  ["/|", "• |"],
  ["Note: testo /|", "Note: testo\n• |"],
  ["Codice: 12/|", null],
  ["• pezzo|", "• pezzo\n• |"],
  ["• |\nNote:", "|\nNote:"],
  ["Note: testo|", null],
  ["Quantità: 12| pezzi", "Quantità: 12\n• | pezzi"],
]) {
  test("Scorciatoia elenco: " + input, () => {
    const edit = getSlipListEdit(input.replace("|", ""), input.indexOf("|"))
    assert.equal(edit ? edit.content.slice(0, edit.caret) + "|" + edit.content.slice(edit.caret) : null, expected)
  })
}
