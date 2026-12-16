declare module "pdfmake/build/pdfmake" {
  export type PdfNode = {
    text?: string | Array<string | PdfNode>
    fontSize?: number
    bold?: boolean
    color?: string
    characterSpacing?: number
    image?: string
    fit?: [number, number]
    alignment?: "left" | "center" | "right"
    margin?: [number, number, number, number]
    width?: number | "*"
    columnGap?: number
    fillColor?: string
    stack?: PdfNode[]
    columns?: PdfNode[]
    canvas?: Array<
      { type: "line"; x1: number; y1: number; x2: number; y2: number; lineWidth: number; lineColor: string } |
      { type: "polyline"; points: Array<{ x: number; y: number }>; closePath: boolean; color: string }
    >
    unbreakable?: boolean
    layout?: "noBorders" | {
      hLineColor?: (index: number) => string
      hLineWidth?: (index: number) => number
      vLineColor?: () => string
      vLineWidth?: () => number
      paddingLeft?: () => number
      paddingRight?: () => number
      paddingTop?: () => number
      paddingBottom?: () => number
    }
    table?: { headerRows?: number; widths: Array<number | "*">; body: PdfNode[][] }
  }
  const pdfMake: {
    addVirtualFileSystem: (fonts: Record<string, string>) => void
    createPdf: (definition: {
      pageSize: "A4"
      pageMargins: [number, number, number, number]
      defaultStyle: { fontSize: number; lineHeight: number; color?: string }
      content: PdfNode[]
    }) => { getBlob: () => Promise<Blob> }
  }
  export default pdfMake
}

declare module "pdfmake/build/vfs_fonts" {
  const fonts: Record<string, string>
  export default fonts
}
