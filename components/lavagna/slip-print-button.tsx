"use client"

import { useEffect, useRef, useState, type PointerEvent } from "react"
import { MessageCircle, Phone } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { makeSlipPdf, type SlipPrintFields } from "@/lib/slip-print-pdf"
import { quoteLinePrintCells } from "@/lib/slip-quote"
import { whatsappDraftUrl } from "@/lib/slip-whatsapp"

type PdfState = { file: File; url: string; share: boolean }

export function SlipPrintButton(fields: SlipPrintFields) {
  const [job, setJob] = useState<SlipPrintFields | null>(null)
  const [pdf, setPdf] = useState<PdfState | null>(null)
  const [error, setError] = useState("")
  const [messageOpen, setMessageOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const messageLink = useRef<HTMLAnchorElement>(null)
  const press = useRef<{ timer: number; x: number; y: number } | null>(null)
  const suppressClick = useRef(false)

  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer)
    press.current = null
  }
  useEffect(() => cancelPress, [])
  useEffect(() => {
    if (!messageOpen) return
    const dismiss = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setMessageOpen(false)
    }
    document.addEventListener("pointerdown", dismiss)
    return () => document.removeEventListener("pointerdown", dismiss)
  }, [messageOpen])

  const beginPress = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0) return
    cancelPress()
    suppressClick.current = false
    const { clientX: x, clientY: y } = event
    press.current = { x, y, timer: window.setTimeout(() => {
      suppressClick.current = true
      press.current = null
      setMessageOpen(true)
    }, 475) }
  }
  const checkMotion = (event: PointerEvent<HTMLButtonElement>) => {
    if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 10) cancelPress()
  }
  const showMessageFromKeyboard = () => {
    setMessageOpen(true)
    window.requestAnimationFrame(() => messageLink.current?.focus())
  }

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

  const isAppleMobile = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

  const messageNote = [
    ...(fields.lines ?? []).map((line) => quoteLinePrintCells(line).filter(Boolean).join(" · ")),
    fields.note,
  ].filter(Boolean).join("\n")

  const start = () => {
    if (!fields.quote && !fields.repair && !isAppleMobile()) { window.print(); return }
    setPdf(null)
    setError("")
    setJob(fields)
  }

  return <>
    <div ref={wrapper} className="relative shrink-0" onKeyDown={(event) => {
      if (event.key === "Escape" && messageOpen) { event.stopPropagation(); setMessageOpen(false); trigger.current?.focus() }
    }}>
      <Button ref={trigger} type="button" variant="ghost" title="Stampa il foglio"
        aria-keyshortcuts="ArrowDown" aria-expanded={messageOpen}
        className="h-11 shrink-0 touch-manipulation select-none flex-col gap-0 rounded-xl px-2 text-[10px] font-semibold [-webkit-touch-callout:none]"
        onPointerDown={beginPress} onPointerMove={checkMotion} onPointerUp={cancelPress} onPointerCancel={cancelPress}
        onPointerLeave={cancelPress}
        onContextMenu={(event) => { event.preventDefault(); cancelPress(); suppressClick.current = true; setMessageOpen(true) }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") suppressClick.current = false
          if (event.key === "ArrowDown" || event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
            event.preventDefault(); showMessageFromKeyboard()
          }
        }}
        onClick={() => {
          if (suppressClick.current) { suppressClick.current = false; return }
          setMessageOpen(false)
          start()
        }}>
        <span aria-hidden="true" className="text-base leading-5">🖨️</span>
        <span>Stampa</span>
        <span className="sr-only">. Tieni premuto o premi freccia giù per Messaggio WhatsApp.</span>
      </Button>
      {messageOpen && <div className="absolute right-0 top-full z-30 mt-1 rounded-xl border border-border bg-popover p-1 shadow-lg">
        <a ref={messageLink} className="flex min-h-11 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold text-popover-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          aria-label="Messaggio WhatsApp" href={whatsappDraftUrl(fields.title, messageNote, fields.phone)} target={isAppleMobile() ? undefined : "_blank"} rel="noopener noreferrer">
          <span aria-hidden="true" className="relative inline-grid size-6 shrink-0 place-items-center rounded-full bg-[#12854b] text-white">
            <MessageCircle className="size-4.5"/><Phone className="absolute size-2"/>
          </span>
          Messaggio
        </a>
      </div>}
    </div>
    <Dialog open={job !== null} onOpenChange={(open) => { if (!open) { setJob(null); setPdf(null); setError("") } }}>
      <DialogContent hiddenTitle="Stampa il foglio" className="rounded-2xl">
        <DialogHeader>
          <DialogTitle>Stampa il foglio</DialogTitle>
          <DialogDescription>Apri il PDF e scegli «Stampa» dal visualizzatore. Puoi anche condividerlo, se il dispositivo lo consente.</DialogDescription>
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
