export type SlipPrintFields = { title: string; contact: string; note: string }

export async function makeSlipPdf({ title, contact, note }: SlipPrintFields): Promise<File> {
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
    import("pdfmake/build/pdfmake"),
    import("pdfmake/build/vfs_fonts"),
  ])
  pdfMake.addVirtualFileSystem(fonts)
  const blob = await pdfMake.createPdf({
    pageSize: "A4",
    pageMargins: [48, 48, 48, 48],
    defaultStyle: { fontSize: 11, lineHeight: 1.15 },
    content: [
      { text: title, fontSize: 19, bold: true, margin: [0, 0, 0, 12] },
      ...(contact ? [{ text: "Contatto: " + contact, margin: [0, 0, 0, 12] as [number, number, number, number] }] : []),
      { text: note.replace(/\r\n?/g, "\n") },
    ],
  }).getBlob()
  const fileStem = title.replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").trim().slice(0, 80).trim()
  return new File([blob], (fileStem || "Foglio Fernot") + ".pdf", { type: "application/pdf" })
}
