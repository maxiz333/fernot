"use client"

import { useEffect, useState } from "react"
import { SlipEditor } from "@/components/lavagna/slip-editor"
import { useStore, type Slip } from "@/lib/store"

const date = new Date("2026-12-15T10:00:00+01:00")
const quote: Slip = {
  id: "demo-preventivo", shelfId: "preventivi", type: "preventivo",
  title: "Materiale per officina", content: "Ritiro in ferramenta.\nMateriale pronto su conferma.",
  isUrgent: false, createdAt: date, updatedAt: date,
  quoteLinesJson: JSON.stringify([
    { id: "demo-riga-1", article: "Dischi abrasivi Ø 115 mm", quantity: "3", unitPrice: "4,90", totalOverride: "" },
    { id: "demo-riga-2", article: "Guanti da lavoro", quantity: "2", unitPrice: "6,80", totalOverride: "12,50" },
  ]),
}
const contact: Slip = {
  id: "demo-cliente", shelfId: "clienti", type: "contatto", title: "Mario Rossi",
  content: "Nome: Mario Rossi\nTelefono: 000 000 0000", contactEmail: "mario@example.com", isUrgent: false, createdAt: date, updatedAt: date,
}
const note: Slip = { id: "demo-nota", shelfId: "note", type: "vuoto", title: "Nota di prova", content: "Esempio di nota.", isUrgent: false, createdAt: date, updatedAt: date }
const storageKey = "fernot-preventivo-demo-v1"
const noOp = async () => {}
const persist = (slips: Slip[]) => {
  try { localStorage.setItem(storageKey, JSON.stringify(slips)) } catch {}
  return { slips, allSlips: slips }
}

export default function QuoteDemo() {
  const [ready, setReady] = useState(false)
  const open = (id: string, shelfId: string) => useStore.setState({ activeSlipId: id, activeSidebarShelfId: shelfId })
  useEffect(() => {
    let slips = [quote, contact, note]
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null") as Slip[] | null
      if (Array.isArray(saved) && saved.every((item) => slips.some((entry) => entry.id === item.id))) slips = saved.map((item) => ({ ...item, createdAt: new Date(item.createdAt), updatedAt: new Date(item.updatedAt) }))
    } catch {}
    useStore.setState({
      slips, allSlips: slips, isLoading: false, activeSlipId: quote.id, activeSidebarShelfId: slips[0].shelfId,
      slipLinks: { [quote.id]: [contact.id], [contact.id]: [quote.id] }, draftContactInfo: {},
      updateSlip: async (id, fields) => { useStore.setState((state) => persist(state.slips.map((slip) => slip.id === id ? { ...slip, ...fields } : slip))) },
      saveSlip: noOp, flushSlipMeta: noOp, setStructuredQuantity: noOp, labelSlipLink: noOp,
      linkSlipsTogether: noOp, unlinkSlips: noOp, setSlipDueDate: noOp, setSlipStatus: noOp,
      ensureDraftContact: () => {}, removeSlip: noOp,
      addSlip: async () => { throw new Error("Non disponibile nella prova") },
      transformQuoteToOrder: async (id) => {
        useStore.setState((state) => ({ ...persist(state.slips.map((slip) => slip.id === id ? { ...slip, shelfId: "ordini", type: "vuoto" } : slip)), slipOrigins: { [id]: "preventivo" } }))
        return true
      },
    })
    setReady(true)
  }, [])
  return <main className="flex h-dvh flex-col bg-background">
    <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 p-2 text-sm"><strong>Fernot · dati di prova</strong>
      <button className="rounded border px-2 py-1" onClick={() => open(quote.id, useStore.getState().slips.find((slip) => slip.id === quote.id)?.shelfId ?? "preventivi")}>Apri preventivo</button>
      <button className="rounded border px-2 py-1" onClick={() => open(contact.id, "clienti")}>Apri contatto</button>
      <button className="rounded border px-2 py-1" onClick={() => document.documentElement.classList.toggle("dark")}>Cambia tema</button>
      <button className="rounded border px-2 py-1" onClick={() => open(note.id, "note")}>Apri nota</button>
    </div>
    <div className="mx-auto min-h-0 w-full max-w-3xl flex-1 border-x border-border">
      {ready && <SlipEditor onOpenLinked={open} focusTitleId={null} onTitleFocusHandled={() => {}} />}
    </div>
  </main>
}
