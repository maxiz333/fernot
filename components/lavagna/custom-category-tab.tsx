"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { useStore } from "@/lib/store"
import { Button } from "@/components/ui/button"
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"

export function CustomCategoryTab({ id, name, selected, onSelect, children }: {
  id: string; name: string; selected: boolean; onSelect: () => void; children: ReactNode
}) {
  const hasSheets = useStore((state) => state.allSlips.some((slip) => slip.shelfId === id && !slip.appMeta?.trashedAt && !state.trash.some(({ slip: gone }) => gone.id === slip.id))
    || state.slips.some((slip) => slip.shelfId === id))
  const remove = useStore((state) => state.removeShelf)
  const [dialog, setDialog] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const wasLong = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const press = useRef<{ timer: number; x: number; y: number } | null>(null)
  const cancel = () => { if (press.current) window.clearTimeout(press.current.timer); press.current = null }
  useEffect(() => cancel, [])
  const show = () => { setError(""); setDialog(true) }
  const confirm = async () => {
    if (busy || hasSheets) return
    setBusy(true)
    try {
      const result = await remove(id)
      if (result === "removed") setDialog(false)
      else if (result === "not-empty") setError("Non puoi eliminare un progetto che contiene ancora fogli.")
      else setError("Non riesco a verificare se il progetto è vuoto. Controlla la connessione e riprova.")
    } finally { setBusy(false) }
  }
  return <>
    <Button ref={trigger} id={`fernot-tab-${id}`} type="button" size="sm" variant={selected ? "default" : "outline"}
      className="category-nav-button h-9 shrink-0 select-none gap-1.5 rounded-xl px-2.5 [-webkit-touch-callout:none] sm:gap-2 sm:px-3"
      aria-haspopup="dialog" aria-keyshortcuts="Shift+F10" title={name + ": tieni premuto per le opzioni"}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return
        cancel(); wasLong.current = false
        const {clientX: x, clientY: y} = event
        press.current = {x, y, timer:window.setTimeout(() => { press.current = null; wasLong.current = true; show() }, 500)}
      }}
      onPointerMove={(event) => { if (press.current && Math.hypot(event.clientX-press.current.x,event.clientY-press.current.y)>9) cancel() }}
      onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
      onContextMenu={(event) => { event.preventDefault(); cancel(); wasLong.current = true; show() }}
      onKeyDown={(event) => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) { event.preventDefault(); show() }
      }}
      onClick={(event) => {
        if (wasLong.current && event.detail > 0) { wasLong.current = false; return }
        onSelect()
      }}>
      {children}
    </Button>
    <AlertDialog open={dialog} onOpenChange={(open) => { if (!busy) setDialog(open) }}>
      <AlertDialogContent className="rounded-2xl sm:max-w-sm" onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.focus() }}>
        <AlertDialogHeader>
          <AlertDialogTitle>{hasSheets ? "Progetto non eliminabile" : "Eliminare il progetto?"}</AlertDialogTitle>
          <AlertDialogDescription>{hasSheets ? `«${name}» contiene fogli. Non verrà eliminato.` : `«${name}» verrà rimosso da questo browser solo se non contiene fogli attivi. Il Cestino resta invariato.`}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{hasSheets ? "Chiudi" : "Annulla"}</AlertDialogCancel>
          {!hasSheets && <Button variant="destructive" type="button" disabled={busy || Boolean(error.startsWith("Non puoi"))}
            onClick={() => void confirm()}>{busy ? "Verifica…" : "Elimina progetto"}</Button>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>
}
