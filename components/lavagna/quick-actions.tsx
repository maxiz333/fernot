"use client"

import { useRef, useState } from "react"
import { useStore } from "@/lib/store"
import { FileText, Plus, ShoppingBasket, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

const quickCreateOptions = [
  {
    id: "contatto",
    label: "Contatto",
    icon: UserRound,
    shelfId: "clienti",
    type: "contatto" as const,
    title: "Nuovo Contatto",
    content: "",
  },
  {
    id: "preventivo",
    label: "Preventivo",
    icon: FileText,
    shelfId: "preventivi",
    type: "preventivo" as const,
    title: "Nuovo Preventivo",
    content: "Articoli:\nQuantità:\nDa ordinare:\nNote:",
  },
  {
    id: "ordine",
    label: "Ordine articoli",
    icon: ShoppingBasket,
    shelfId: "ordini",
    type: "vuoto" as const,
    title: "Nuovo Ordine Articoli",
    content: "Ordine:\nCodice/misura:\nQuantità:\nFornitore:\nNote:",
  },
  {
    id: "vuoto",
    label: "Foglio Vuoto",
    icon: Plus,
    shelfId: "note",
    type: "vuoto" as const,
    title: "Nuovo Foglio",
    content: "",
    followsShelf: true,
  },
]

export function QuickActions({ onCreateSuccess }: { onCreateSuccess: (id: string, shelfId: string) => void }) {
  const { addSlip, setActiveSlip, activeSidebarShelfId } = useStore()
  const [isCreating, setIsCreating] = useState(false)
  const [open, setOpen] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const createdFromMenuRef = useRef(false)
  const triggerLabel = activeSidebarShelfId === "preventivi" ? "Nuovo preventivo"
    : activeSidebarShelfId === "ordini" ? "Nuovo ordine"
      : activeSidebarShelfId === "clienti" ? "Nuovo contatto"
        : activeSidebarShelfId === "note" ? "Nuova nota" : "Nuovo foglio"

  const handleCreateSlip = async (option: (typeof quickCreateOptions)[number]) => {
    if (isCreating) return
    setIsCreating(true)
    setCreateError(null)
    try {
      const targetShelf = "followsShelf" in option && option.followsShelf
        ? activeSidebarShelfId ?? "note"
        : option.shelfId
      const newId = await addSlip({
        shelfId: targetShelf,
        title: option.title,
        content: option.content,
        type: option.type,
      })
      if (!useStore.getState().slips.some((slip) => slip.id === newId)) {
        throw new Error("created_slip_missing")
      }
      setActiveSlip(newId)
      onCreateSuccess(newId, targetShelf)
      createdFromMenuRef.current = true
      window.setTimeout(() => setOpen(false), 0)
    } catch {
      setCreateError("Impossibile creare il foglio. Controlla la connessione e riprova.")
      setOpen(true)
    } finally {
      setIsCreating(false)
    }
  }

  return (
    <div className="relative z-40 shrink-0">
      <DropdownMenu open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (nextOpen) setCreateError(null) }}>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            className="fernot-action-new-trigger"
            disabled={isCreating}
            aria-label={triggerLabel}
            title={triggerLabel}
          >
            <Plus className="h-4 w-4" />
            <span>{triggerLabel}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" sideOffset={12} onCloseAutoFocus={(event) => { if (createdFromMenuRef.current) { event.preventDefault(); createdFromMenuRef.current = false } }} className="w-[min(20rem,calc(100vw-2rem))] rounded-2xl p-2 shadow-xl">
          <DropdownMenuLabel className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Crea una nuova scheda</DropdownMenuLabel>
          {quickCreateOptions.filter((option) => option.id !== "vuoto" && !(option.id === "contatto" && activeSidebarShelfId === null)).map((option) => (
            <DropdownMenuItem
              key={option.id}
              onSelect={() => { void handleCreateSlip(option) }}
              disabled={isCreating}
              className="min-h-14 gap-3 rounded-xl px-3 py-2.5"
            >
              <span className={option.id === "ordine" ? "flex h-9 w-9 items-center justify-center rounded-xl bg-sky/15 text-sky" : option.id === "contatto" ? "flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-accent" : "flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"}>
                {option.id === "preventivo" ? <span aria-hidden="true" className="text-sm">📈</span> : <option.icon className="h-4 w-4" />}
              </span>
              <span className="min-w-0"><span className="block font-semibold">{option.label}</span><span className="block text-[11px] text-muted-foreground">{option.shelfId === "clienti" ? "Contatti" : option.shelfId === "ordini" ? "Ordini Articoli" : "Preventivi"}</span></span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator className="my-2" />
          <DropdownMenuItem onSelect={() => { void handleCreateSlip(quickCreateOptions[3]) }} disabled={isCreating} className="min-h-11 gap-3 rounded-xl px-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-secondary text-sm" aria-hidden="true">📝</span>
            <span><span className="block font-medium">Foglio vuoto</span><span className="block text-[11px] text-muted-foreground">Nello scaffale selezionato</span></span>
          </DropdownMenuItem>
          {createError && <p role="alert" className="px-3 py-2 text-xs text-destructive">{createError}</p>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
