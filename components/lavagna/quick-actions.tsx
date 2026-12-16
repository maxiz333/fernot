"use client"

import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { repairShelfId, repairTitle } from "@/lib/slip-repair"
import { useStore } from "@/lib/store"
import { FileText, Plus, ShoppingBasket, UserRound, Wrench } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

const quickCreateOptions = [
  { id: "contatto", label: "Contatto", icon: UserRound, shelfId: "clienti", type: "contatto" as const, title: "Nuovo Contatto", content: "" },
  { id: "preventivo", label: "Preventivo", icon: FileText, shelfId: "preventivi", type: "preventivo" as const, title: "Nuovo Preventivo", content: "" },
  { id: "ordine", label: "Ordine articoli", icon: ShoppingBasket, shelfId: "ordini", type: "vuoto" as const, title: "Nuovo Ordine Articoli", content: "Ordine:\nCodice/misura:\nQuantità:\nFornitore:\nNote:" },
  { id: "vuoto", label: "Foglio Vuoto", icon: Plus, shelfId: "note", type: "vuoto" as const, title: "Nuovo Foglio", content: "" },
  { id: "riparazione", label: "Riparazioni", icon: Wrench, shelfId: repairShelfId, type: "vuoto" as const, title: repairTitle, content: "" },
]

export function QuickActions({ onCreateSuccess }: { onCreateSuccess: (id: string, shelfId: string) => void }) {
  const { addSlip, setActiveSlip, activeSidebarShelfId } = useStore()
  const [isCreating, setIsCreating] = useState(false)
  const [open, setOpen] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const createdFromMenuRef = useRef(false)
  const [categoryActionsTarget, setCategoryActionsTarget] = useState<HTMLElement | null>(null)

  useEffect(() => {
    setCategoryActionsTarget(document.getElementById("fernot-list-actions"))
  }, [])

  const isAllView = activeSidebarShelfId === null
  const isKnownShelf = ["preventivi", "ordini", "clienti", "note", repairShelfId].includes(activeSidebarShelfId ?? "")
  const triggerLabel = activeSidebarShelfId === "preventivi" ? "Nuovo preventivo"
    : activeSidebarShelfId === "ordini" ? "Nuovo ordine"
      : activeSidebarShelfId === "clienti" ? "Nuovo contatto"
        : activeSidebarShelfId === "note" ? "Nuova nota" : activeSidebarShelfId === repairShelfId ? repairTitle : "Nuovo foglio"
  const directOption = activeSidebarShelfId === "preventivi" ? quickCreateOptions[1]
    : activeSidebarShelfId === "ordini" ? quickCreateOptions[2]
      : activeSidebarShelfId === "clienti" ? quickCreateOptions[0]
        : activeSidebarShelfId === repairShelfId ? quickCreateOptions[4] : quickCreateOptions[3]

  const handleCreateSlip = async (option: (typeof quickCreateOptions)[number], fromMenu = false, shelfOverride?: string) => {
    if (isCreating) return
    setIsCreating(true)
    setCreateError(null)
    if (fromMenu) createdFromMenuRef.current = true
    try {
      const targetShelf = shelfOverride ?? option.shelfId
      const newId = await addSlip({ shelfId: targetShelf, title: option.title, content: option.content, type: option.type })
      if (!useStore.getState().slips.some((slip) => slip.id === newId)) throw new Error("created_slip_missing")
      setActiveSlip(newId)
      onCreateSuccess(newId, targetShelf)
      if (fromMenu) window.setTimeout(() => setOpen(false), 0)
    } catch {
      setCreateError("Impossibile creare il foglio. Controlla la connessione e riprova.")
      if (fromMenu) setOpen(true)
    } finally {
      setIsCreating(false)
    }
  }

  const categoryButton = !isAllView && categoryActionsTarget ? createPortal(
    <Button type="button" size="sm" className="fernot-action-context-trigger" disabled={isCreating} aria-label={"+ " + triggerLabel} title={triggerLabel}
      onClick={() => { void handleCreateSlip(directOption, false, !isKnownShelf ? (activeSidebarShelfId ?? undefined) : undefined) }}>
      {activeSidebarShelfId === repairShelfId ? <span aria-hidden="true">🔧</span> : <Plus aria-hidden="true" className="h-4 w-4"/>}<span>{triggerLabel}</span>
    </Button>, categoryActionsTarget
  ) : null

  return (
    <>
      {categoryButton}
      <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] right-4 z-50 sm:bottom-6 sm:right-6">
        {createError && <p role="alert" className="mb-2 max-w-[min(18rem,calc(100vw-2rem))] rounded-xl border border-destructive/30 bg-background p-3 text-xs text-destructive shadow-lg">{createError}</p>}
        <DropdownMenu open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (nextOpen) setCreateError(null) }}>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="icon" className="fernot-action-new-trigger h-12 w-12 rounded-full shadow-lg" disabled={isCreating} aria-label="Crea una nuova scheda" title="Crea una nuova scheda">
              <Plus aria-hidden="true" className="h-5 w-5"/>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" sideOffset={12} onCloseAutoFocus={(event) => { if (createdFromMenuRef.current) { event.preventDefault(); createdFromMenuRef.current = false } }} className="w-[min(20rem,calc(100vw-2rem))] rounded-2xl p-2 shadow-xl">
            <DropdownMenuLabel className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Crea una nuova scheda</DropdownMenuLabel>
            {quickCreateOptions.map((option) => (
              <DropdownMenuItem key={option.id} onSelect={() => { void handleCreateSlip(option, true) }} disabled={isCreating} className="min-h-14 gap-3 rounded-xl px-3 py-2.5">
                <span className={option.id === "ordine" ? "flex h-9 w-9 items-center justify-center rounded-xl bg-sky/15 text-sky" : option.id === "contatto" ? "flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-accent" : "flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"}>
                  {option.id === "preventivo" ? <span aria-hidden="true" className="text-sm">📈</span> : option.id === "vuoto" ? <span aria-hidden="true" className="text-sm">📝</span> : option.id === "riparazione" ? <span aria-hidden="true" className="text-sm">🔧</span> : <option.icon className="h-4 w-4"/>}
                </span>
                <span className="min-w-0"><span className="block font-semibold">{option.label}</span><span className="block text-[11px] text-muted-foreground">{option.id === "contatto" ? "Contatti" : option.id === "preventivo" ? "Preventivi" : option.id === "ordine" ? "Ordini Articoli" : option.id === "riparazione" ? "Ricevuta e dati del prodotto" : "Note"}</span></span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  )
}
