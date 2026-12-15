declare module "pdfmake/build/pdfmake" {
  type PdfText = { text: string; fontSize?: number; bold?: boolean; margin?: [number, number, number, number] }
  const pdfMake: {
    addVirtualFileSystem: (fonts: Record<string, string>) => void
    createPdf: (definition: {
      pageSize: "A4"
      pageMargins: [number, number, number, number]
      defaultStyle: { fontSize: number; lineHeight: number }
      content: PdfText[]
    }) => { getBlob: () => Promise<Blob> }
  }
  export default pdfMake
}

declare module "pdfmake/build/vfs_fonts" {
  const fonts: Record<string, string>
  export default fonts
}
