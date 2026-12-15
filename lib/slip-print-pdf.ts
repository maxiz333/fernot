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

export async function makeSlipPdf({ title, contactName, phone, heading, note }: SlipPrintFields): Promise<File> {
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
    pageMargins: [48, 40, 48, 48],
    defaultStyle: { fontSize: 11, lineHeight: 1.15, color: "#18181b" },
    content: [
      { image: logo, fit: [118, 74], alignment: "left", margin: [0, 0, 0, 13] },
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: 499, y2: 0, lineWidth: 3, lineColor: "#e5bf11" }], margin: [0, 0, 0, 18] },
      { layout: "noBorders", table: { widths: ["*", 9, "*"], body: [[panel("NOME", contactName), { text: "" }, panel("TELEFONO", phone)]] }, margin: [0, 0, 0, 20] },
      { columns: [
        { text: heading, width: 83, fontSize: 10, bold: true, color: "#52525b", margin: [0, 5, 0, 0] },
        { text: title, width: "*", fontSize: 19, bold: true },
      ], columnGap: 10, margin: [0, 0, 0, 13] },
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: 499, y2: 0, lineWidth: 0.7, lineColor: "#d4d4d8" }], margin: [0, 0, 0, 13] },
      { text: note.replace(/\r\n?/g, "\n") },
    ],
  }).getBlob()
  const fileStem = title.replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").trim().slice(0, 80).trim()
  return new File([blob], (fileStem || "Foglio Fernot") + ".pdf", { type: "application/pdf" })
}
