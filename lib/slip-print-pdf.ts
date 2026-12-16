import type { PdfNode as Content } from "pdfmake/build/pdfmake"
import { companyPrintLines, quoteHeaders, quoteLinePrintCells, type QuoteLine } from "./slip-quote"

export const slipPrintLogo = "/fernot-logo-rattazzi.png"

export function slipPrintHeading(shelfId: string): string {
  if (shelfId === "preventivi") return "Preventivo per"
  if (shelfId === "ordini") return "Ordine per"
  if (shelfId === "clienti") return "Contatto"
  if (shelfId === "note") return "Nota"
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
}

let logoData: Promise<string> | undefined
function readLogo() {
  if (logoData) return logoData
  logoData = fetch(slipPrintLogo).then((response) => {
    if (!response.ok) throw new Error("Missing print logo")
    return response.blob()
  }).then((blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })).catch((error) => { logoData = undefined; throw error })
  return logoData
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
      { image: logo, width: 108, fit: [108, 78] },
      { stack: companyPrintLines.map((text, i) => ({ text, fontSize: i ? 8.3 : 13, bold: !i, margin: [0, 0, 0, i === 1 ? 4 : 2] })), alignment: "right", width: "*" },
    ], columnGap: 13, margin: [0, 0, 0, 14] },
    { canvas: [
      { type: "polyline", points: [{ x: 0, y: 0 }, { x: 256, y: 0 }, { x: 244, y: 10 }, { x: 0, y: 10 }], closePath: true, color: "#28323a" },
      { type: "polyline", points: [{ x: 261, y: 0 }, { x: 509, y: 0 }, { x: 509, y: 10 }, { x: 249, y: 10 }], closePath: true, color: "#ecc91c" },
    ], margin: [0, 0, 0, 21] },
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

export async function makeSlipPdf(fields: SlipPrintFields): Promise<File> {
  const { title, contactName, phone, heading, note, email, lines, quote } = fields
  const [{ default: pdfMake }, { default: fonts }, logo] = await Promise.all([
    import("pdfmake/build/pdfmake"),
    import("pdfmake/build/vfs_fonts"),
    readLogo(),
  ])
  pdfMake.addVirtualFileSystem(fonts)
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
    pageMargins: quote ? [43, 40, 43, 42] : [48, 40, 48, 48],
    defaultStyle: { fontSize: 11, lineHeight: 1.15, color: "#18181b" },
    content: quote ? quotePage(fields, logo) : [
      { image: logo, fit: [118, 74], alignment: "left", margin: [0, 0, 0, 13] },
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: 499, y2: 0, lineWidth: 3, lineColor: "#e5bf11" }], margin: [0, 0, 0, 18] },
      { layout: "noBorders", table: { widths: ["*", 9, "*"], body: [[panel("NOME", contactName), { text: "" }, panel("TELEFONO", phone)]] }, margin: [0, 0, 0, 20] },
      ...(email ? [{ text: email, margin: [0, 0, 0, 11] as [number, number, number, number] }] : []),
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
