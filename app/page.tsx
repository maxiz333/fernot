"use client"

import { createPortal } from "react-dom"
import { SlipPrintButton } from "@/components/lavagna/slip-print-button"

const example = {
  title: "Preventivo di prova",
  contact: "Cliente di esempio",
  note: "Quantità: 5\n• Viti in acciaio\n• Rondelle € 2,50",
}

export default function PrintTrial() {
  return <main className="mx-auto max-w-lg space-y-4 p-5 text-foreground">
    <p className="text-sm text-muted-foreground">Fernot · Prova con dati finti</p>
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">{example.title}</h1>
      <SlipPrintButton {...example}/>
    </div>
    <p className="text-sm">{example.contact}</p>
    <p className="whitespace-pre-wrap rounded-xl border border-border p-3">{example.note}</p>
    <p className="text-sm text-muted-foreground">Tocca «Stampa» per il PDF. Tieni premuto per vedere «Messaggio». Non è impostato alcun destinatario.</p>
    {typeof document !== "undefined" && createPortal(<article className="fernot-print-sheet" aria-hidden="true"><h1>{example.title}</h1><p>{example.contact}</p><div className="fernot-print-note">{example.note}</div></article>, document.body)}
  </main>
}
