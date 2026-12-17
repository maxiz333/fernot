import { normalizeReceiptField, repairLimits, repairShelfId, type RepairReceipt } from "./slip-repair"
import type { PdfNode as Content } from "pdfmake/build/pdfmake"
import { companyPrintLines, quoteBand, quoteHeaders, quoteLinePrintCells, type QuoteLine } from "./slip-quote"

export const slipPrintLogo = "/fernot-logo-rattazzi.png"

export function slipPrintHeading(shelfId: string): string {
  if (shelfId === "preventivi") return "Preventivo per"
  if (shelfId === "ordini") return "Ordine per"
  if (shelfId === "clienti") return "Contatto"
  if (shelfId === "note") return "Nota"
  if (shelfId === repairShelfId) return "Ricevuta di riparazione"
  return "Foglio"
}

export type SlipPrintFields = {
  title: string
  contactName: string
  phone: string
  heading: string
  note: string
  email?: string
  lines?: QuoteLine[]
  quote?: { date: string; lines: QuoteLine[] }
  repair?: RepairReceipt
}

const repairTemplateAsset = "/fernot-ricevuta-riparazione.png"
const printImages = new Map<string, Promise<string>>()
function readPrintImage(asset: string) {
  const cached = printImages.get(asset)
  if (cached) return cached
  const image = fetch(asset).then((response) => {
    if (!response.ok) throw new Error("Missing print image")
    return response.blob()
  }).then((blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })).catch((error) => { printImages.delete(asset); throw error })
  printImages.set(asset, image)
  return image
}

function printTable(lines: QuoteLine[]): Content {
  return {
    margin: [0, 0, 0, 17],
    table: {
      headerRows: 1,
      widths: ["*", 58, 79, 69],
      body: [
        quoteHeaders.map((text, i) => ({ text: text.toUpperCase(), bold: true, fontSize: 9, fillColor: "#f0f2f3", alignment: i === 0 ? "left" : "right" })),
        ...lines.map((line) => quoteLinePrintCells(line).map<Content>((text, i) => ({ text, alignment: i === 0 ? "left" : "right" }))),
      ],
    },
    layout: {
      hLineColor: (i) => i === 1 ? "#e5bf11" : "#b5b9bc",
      hLineWidth: (i) => i === 1 ? 1.4 : 0.6,
      vLineColor: () => "#b5b9bc",
      vLineWidth: () => 0.6,
      paddingLeft: () => 7, paddingRight: () => 7, paddingTop: () => 7, paddingBottom: () => 7,
    },
  }
}

function quotePage(fields: SlipPrintFields, logo: string): Content[] {
  const { title, contactName, phone, email, note, quote } = fields
  return [
    { columns: [
      { image: logo, width: 126, fit: [126, 84] },
      { stack: companyPrintLines.map((text, i) => ({ text, fontSize: i ? 8.3 : 13, bold: !i, margin: [0, 0, 0, i === 1 ? 4 : 2] })), alignment: "right", width: "*" },
    ], columnGap: 13, margin: [0, 0, 0, 14] },
    { canvas: quoteBand.map(({ color, points }) => ({
      type: "polyline" as const, points: points.map(([x, y]) => ({ x, y })), closePath: true, color,
    })), margin: [-25, 0, -25, 21] },
    { columns: [{ text: "PREVENTIVO", bold: true, fontSize: 20 }, { text: `Data: ${quote?.date ?? ""}`, alignment: "right", margin: [0, 5, 0, 0] }], margin: [0, 0, 0, 8] },
    { text: title, bold: true, fontSize: 13, margin: [0, 0, 0, 16] },
    { layout: { hLineColor: () => "#b5b9bc", vLineColor: () => "#b5b9bc", paddingLeft: () => 10, paddingRight: () => 10, paddingTop: () => 8, paddingBottom: () => 8 }, table: {
      widths: ["*"],
      body: [[{ stack: [
        { columns: [{ text: [{ text: "Nome: ", bold: true }, contactName || ""] }, { text: [{ text: "Telefono: ", bold: true }, phone || ""] }], columnGap: 8, margin: [0, 0, 0, 5] },
        ...(email?.trim() ? [{ text: [{ text: "Email: ", bold: true }, email.trim()] }] : []),
      ] }]],
    }, margin: [0, 0, 0, 20] },
    ...(quote?.lines.length ? [printTable(quote.lines)] : []),
    { text: [{ text: "Note: ", bold: true }, ...(note.trim() ? ["\n" + note.replace(/\r\n?/g, "\n")] : [])], margin: [0, 0, 0, 21] },
    { unbreakable: true, columns: [{ text: "Firma / Timbro: __________________", fontSize: 9 }, { text: "Grazie per averci scelto.", fontSize: 9, alignment: "right" }] },
  ]
}

const receiptScale = 595.28 / 864
// Coordinates are taken directly from the supplied 864×1152 image.
const receiptPos = (x: number, y: number) => ({ x: receiptScale * x, y: receiptScale * y })
const charUnits = (value: string) => Array.from(value).reduce((sum, c) =>
  sum + (/[MWmw@%&]/u.test(c) ? .99 : /[A-Z0-9]/u.test(c) ? .78 : /[ .,:!ilt'’]/u.test(c) ? .38 : .68), 0)

const receiptFont = (text: string) => /[^\x20-\x7e\u00a0-\u00ff’‘“”–—…€]/u.test(text) ? "Roboto" : "Helvetica"

function receiptLine(value: string, x: number, y: number, pixels: number, max: number, bold = false): Content[] {
  const text = normalizeReceiptField(value, max)
  if (!text) return []
  const fontSize = Math.min(10, (pixels * receiptScale - 5) / (Math.max(1, charUnits(text)) * (bold ? 1.06 : 1)))
  return [{ text, bold, font: receiptFont(text), fontSize, absolutePosition: receiptPos(x, y + (10 - fontSize) / receiptScale), lineHeight: 1 }]
}
function receiptFault(value: string, copyY: number): Content[] {
  const text = normalizeReceiptField(value, repairLimits.fault)
  if (!text) return []
  const lines: string[] = []
  let current = ""
  for (const char of text) {
    if (charUnits(current + char) > 69 && current) {
      const breakAt = current.lastIndexOf(" ")
      if (breakAt >= 21) {
        lines.push(current.slice(0, breakAt))
        current = current.slice(breakAt + 1)
      } else {
        lines.push(current)
        current = ""
      }
    }
    current += char
  }
  if (current.trim()) lines.push(current.trim())
  const rows = lines.length
  const availableHeight = 75 * receiptScale
  const fontSize = Math.min(8.7, availableHeight / Math.max(1, rows) * .85)
  const stride = rows === 1 ? 0 : Math.min(29, (75 - fontSize / receiptScale) / (rows - 1))
  return lines.map((line, index) => ({
    text: line, font: receiptFont(line), fontSize, lineHeight: 1,
    absolutePosition: receiptPos(index === 0 ? 150 : 84, copyY + 381 + index * stride),
  }))
}
// Only these four original writing rules move. Draw them before adding the values.
const receiptRules = [
  [133, 420, 263], [523, 780, 263], [159, 780, 360.5], [147, 780, 389],
  [133, 420, 732.5], [523, 780, 732.5], [158, 780, 830], [148, 780, 859],
] as const
function loweredReceiptRules(): Content[] {
  return receiptRules.flatMap(([start, end, y]) => {
    const width = (end - start + 2) * receiptScale
    const hideHeight = 3.8 * receiptScale
    return [
      { canvas: [{ type: "polyline" as const, points: [{x:0,y:0},{x:width,y:0},{x:width,y:hideHeight},{x:0,y:hideHeight}],
        color: "#ffffff", closePath: true }], absolutePosition: receiptPos(start - 1, y - 1.65) },
      { canvas: [{ type: "line" as const, x1: 0, x2: (end - start) * receiptScale, y1: 0, y2: 0, lineWidth: .44, lineColor: "#a6a6a6" }],
        absolutePosition: receiptPos(start, y + 4.5) },
    ]
  })
}
function repairPage(fields: SlipPrintFields, template: string, receipt: RepairReceipt): Content[] {
  const date = receipt.date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  return [
    { image: template, width: 595.28, absolutePosition: { x: 0, y: 0 } },
    ...loweredReceiptRules(),
    ...[0, 470].flatMap((copyY) => [
      ...(date ? [
        { canvas: [{ type: "polyline" as const, points: [{x:0,y:0},{x:120*receiptScale,y:0},{x:120*receiptScale,y:29*receiptScale},{x:0,y:29*receiptScale}], closePath: true, color: "#ffffff" }], absolutePosition: receiptPos(681, 191 + copyY) },
        { text: receipt.date, font: "Helvetica", fontSize: 11, absolutePosition: receiptPos(685, 196 + copyY) },
      ] : []),
      ...receiptLine(fields.contactName, 134, 253 + copyY, 283, 110),
      ...receiptLine(fields.phone, 524, 253 + copyY, 254, 30),
      ...receiptLine(receipt.brand, 144, 309 + copyY, 635, repairLimits.brand),
      ...receiptLine(receipt.article, 159, 350 + copyY + (copyY ? 1 : 0), 620, repairLimits.article),
      ...receiptFault(receipt.fault, copyY),
    ])
  ]
}

export async function makeSlipPdf(fields: SlipPrintFields): Promise<File> {
  const { title, contactName, phone, heading, note, email, lines, quote, repair } = fields
  const [{ default: pdfMake }, { default: fonts }, logo] = await Promise.all([
    import("pdfmake/build/pdfmake"),
    import("pdfmake/build/vfs_fonts"),
    readPrintImage(repair ? repairTemplateAsset : slipPrintLogo),
  ])
  pdfMake.addVirtualFileSystem(fonts)
  if (repair) {
    const { default: helvetica } = await import("pdfmake/build/standard-fonts/Helvetica")
    pdfMake.addFontContainer(helvetica)
  }
  const inset: [number, number, number, number] = [10, 7, 10, 7]
  const panel = (label: string, value: string) => ({
    fillColor: "#f5f5f4",
    margin: inset,
    stack: [
      { text: label, color: "#52525b", fontSize: 8, bold: true, characterSpacing: 0.6 },
      { text: value || "—", color: "#18181b", fontSize: 12, margin: [0, 3, 0, 0] as [number, number, number, number] },
    ],
  })
  const blob = await pdfMake.createPdf({
    pageSize: "A4",
    pageMargins: repair ? [0, 0, 0, 0] : quote ? [43, 40, 43, 42] : [48, 40, 48, 48],
    defaultStyle: { fontSize: 11, lineHeight: repair ? 1 : 1.15, color: "#18181b" },
    content: repair ? repairPage(fields, logo, repair) : quote ? quotePage(fields, logo) : [
      { image: logo, fit: [118, 74], alignment: "left", margin: [0, 0, 0, 13] },
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: 499, y2: 0, lineWidth: 3, lineColor: "#e5bf11" }], margin: [0, 0, 0, 18] },
      { layout: "noBorders", table: { widths: ["*", 9, "*"], body: [[panel("NOME", contactName), { text: "" }, panel("TELEFONO", phone)]] }, margin: [0, 0, 0, 20] },
      ...(email?.trim() ? [{ text: email.trim(), margin: [0, 0, 0, 11] as [number, number, number, number] }] : []),
      { columns: [
        { text: heading, width: 83, fontSize: 10, bold: true, color: "#52525b", margin: [0, 5, 0, 0] },
        { text: title, width: "*", fontSize: 19, bold: true },
      ], columnGap: 10, margin: [0, 0, 0, 13] },
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: 499, y2: 0, lineWidth: 0.7, lineColor: "#d4d4d8" }], margin: [0, 0, 0, 13] },
      ...(lines?.length ? [printTable(lines)] : []),
      { text: note.replace(/\r\n?/g, "\n") },
    ],
  }).getBlob()
  const fileStem = title.replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").trim().slice(0, 80).trim()
  return new File([blob], (fileStem || "Foglio Fernot") + ".pdf", { type: "application/pdf" })
}
