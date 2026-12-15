"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { makeSlipPdf, type SlipPrintFields } from "@/lib/slip-print-pdf"

type PdfState = { file: File; url: string; share: boolean }

export function SlipPrintButton(fields: SlipPrintFields) {
  const [job, setJob] = useState<SlipPrintFields | null>(null)
  const [pdf, setPdf] = useState<PdfState | null>(null)
  const [error, setError] = useState("")
  useEffect(() => {
    if (!job) return
    let disposed = false
    let url: string | undefined
    void makeSlipPdf(job).then((file) => {
      if (disposed) return
      url = URL.createObjectURL(file)
      let share = false
      try { share = typeof navigator.share === "function" && navigator.canShare?.({ files: [file] }) === true } catch {}
      setPdf({ file, url, share })
    }).catch(() => { if (!disposed) setError("Non sono riuscito a preparare il PDF. Chiudi e riprova.") })
    return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
  }, [job])

  const start = () => {
    const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
    if (!appleMobile) { window.print(); return }
    setPdf(null)
    setError("")
    setJob(fields)
  }

  return <>
    <Button type="button" variant="ghost" title="Stampa il foglio" onClick={start} className="h-11 shrink-0 flex-col gap-0 rounded-xl px-2 text-[10px] font-semibold">
      <span aria-hidden="true" className="text-base leading-5">🖨️</span>
      <span>Stampa</span>
    </Button>
    <Dialog open={job !== null} onOpenChange={(open) => { if (!open) { setJob(null); setPdf(null); setError("") } }}>
      <DialogContent hiddenTitle="Stampa il foglio" className="rounded-2xl">
        <DialogHeader>
          <DialogTitle>Stampa il foglio</DialogTitle>
          <DialogDescription>Apri il PDF o condividilo, poi scegli «Stampa» nel menu dell’iPhone.</DialogDescription>
        </DialogHeader>
        {!pdf && !error && <p role="status" className="text-sm text-muted-foreground">Preparazione PDF…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {pdf && <DialogFooter>
          <Button asChild variant={pdf.share ? "outline" : "default"}><a href={pdf.url} target="_blank" rel="noopener">Apri PDF</a></Button>
          {pdf.share && <Button type="button" onClick={() => {
            try {
              void navigator.share({ files: [pdf.file] }).catch((failure) => {
                if (failure?.name !== "AbortError") setError("Se non si apre il menu, usa «Apri PDF» e poi «Condividi».")
              })
            } catch { setError("Se non si apre il menu, usa «Apri PDF» e poi «Condividi».") }
          }}>Condividi PDF</Button>}
        </DialogFooter>}
      </DialogContent>
    </Dialog>
  </>
}
