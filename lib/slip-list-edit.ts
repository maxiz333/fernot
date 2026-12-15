// An explicit slash or a quantity field starts a list; an existing bullet continues it.
export function getSlipListEdit(content: string, caret: number): { content: string; caret: number } | null {
  const start = content.lastIndexOf("\n", caret - 1) + 1
  const next = content.indexOf("\n", caret)
  const end = next < 0 ? content.length : next
  const line = content.slice(start, end)
  const before = content.slice(start, caret)
  if (caret === end && /^(?:[ \t]*|.*[ \t])\/[ \t]*$/.test(before)) {
    const kept = before.replace(/[ \t]*\/[ \t]*$/, "")
    const insert = kept ? kept + "\n• " : "• "
    return { content: content.slice(0, start) + insert + content.slice(end), caret: start + insert.length }
  }
  if (/^[ \t]*•[ \t]*$/.test(line) && caret === end) {
    return { content: content.slice(0, start) + content.slice(end), caret: start }
  }
  const heading = before.match(/^[ \t]*(?:quantit[aà]|q\.?[ \t]*t[aà]\.?)[ \t]*:/i)
  const bullet = /^[ \t]*•[ \t]+/.test(before)
  if (!heading && !bullet) return null
  return { content: content.slice(0, caret) + "\n• " + content.slice(caret), caret: caret + 3 }
}
