"use client"

import { isRepairShelf, repairShelfId } from "@/lib/slip-repair"
import { useEffect, useMemo, useState } from "react"
import { useStore, isWorkflowClosed, type Slip } from "@/lib/store"
import { SlipIcon } from "@/components/lavagna/slip-icon"
import { useSlipLinkColors } from "@/hooks/use-slip-link-colors"
import { cn } from "@/lib/utils"
import { CalendarDays, Clock3 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

function formatRelativeTime(date: Date): string {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000)
  if (minutes < 1) return "Adesso"
  if (minutes === 1) return "un minuto fa"
  if (minutes < 60) return `${minutes} minuti fa`
  const hours = Math.floor(minutes / 60)
  if (hours === 1) return "un'ora fa"
  if (hours < 24) return `${hours} ore fa`
  const days = Math.floor(hours / 24)
  if (days === 1) return "un giorno fa"
  if (days < 7) return `${days} giorni fa`
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short" }).format(date)
}

function formatCompactRelativeTime(date: Date): string {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000)
  if (minutes < 1) return "Adesso"
  if (minutes < 60) return `${minutes}m fa`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h fa`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}g fa`
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short" }).format(date)
}

interface SlipListProps { onSlipSelect?: (slip: Slip) => void }
type WorkflowFilter = "in_corso" | "accettati" | "non_accettati" | "completati"
type CreatedDateFilter = "all" | "today" | "yesterday" | "day_before_yesterday"
const localDateKey = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`

export function SlipList({ onSlipSelect }: SlipListProps) {
  const { activeSlipId, setActiveSlip, getFilteredSlips, shelves, searchQuery, isLoading, slipStatuses, orderProgress, slipTasks, slipLinks, slipLinkCaptions, slips, activeSidebarShelfId, legacyRepairShelfIds } = useStore()
  const [workflowFilter, setWorkflowFilter] = useState<WorkflowFilter>("in_corso")
  const [createdDateFilter, setCreatedDateFilter] = useState<CreatedDateFilter>("all")
  const linkColors = useSlipLinkColors()
  const filteredSlips = getFilteredSlips()
  const isSearching = searchQuery.trim().length > 0
  const workflowCategory = activeSidebarShelfId === "preventivi" || activeSidebarShelfId === "ordini" || activeSidebarShelfId === repairShelfId ? activeSidebarShelfId : null
  useEffect(() => { setWorkflowFilter("in_corso"); setCreatedDateFilter("all") }, [workflowCategory])
  const visibleSlips = useMemo(() => {
    if (isSearching) return filteredSlips
    const now = new Date()
    const todayKey = localDateKey(now)
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    const dayBeforeYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2)
    const targetDate = createdDateFilter === "today" ? todayKey
      : createdDateFilter === "yesterday" ? localDateKey(yesterday)
        : createdDateFilter === "day_before_yesterday" ? localDateKey(dayBeforeYesterday) : null
    let results = targetDate ? filteredSlips.filter((slip) => localDateKey(slip.createdAt) === targetDate) : filteredSlips
    if (!workflowCategory) return results.filter((slip) => !isWorkflowClosed(slip, slipStatuses, orderProgress))
    if (workflowCategory === "preventivi") {
      results = results.filter((slip) => slip.shelfId === "preventivi")
      if (workflowFilter === "accettati") return results.filter((slip) => slipStatuses[slip.id] === "accettato")
      if (workflowFilter === "non_accettati") return results.filter((slip) => slipStatuses[slip.id] === "rifiutato")
      return results.filter((slip) => slipStatuses[slip.id] !== "accettato" && slipStatuses[slip.id] !== "rifiutato")
    }
    if (workflowCategory === repairShelfId) return results.filter((slip) => (slipStatuses[slip.id] === "completato") === (workflowFilter === "completati"))
    results = results.filter((slip) => slip.shelfId === "ordini")
    return workflowFilter === "completati"
      ? results.filter((slip) => isWorkflowClosed(slip, slipStatuses, orderProgress))
      : results.filter((slip) => !isWorkflowClosed(slip, slipStatuses, orderProgress))
  }, [filteredSlips, isSearching, workflowCategory, workflowFilter, createdDateFilter, slipStatuses, orderProgress])

  const getShelfName = (shelfId: string) => shelves.find((s) => s.id === shelfId)?.name || "Sconosciuto"
  const getCategoryLabel = (shelfId: string) => shelfId === "ordini" ? "Ordine articoli" : shelfId === "clienti" ? "Contatto" : shelfId === "preventivi" ? "Preventivo" : getShelfName(shelfId)
  const getWorkflowLabel = (slipId: string, shelfId: string) => {
    const status = slipStatuses[slipId]
    if (shelfId === "preventivi") return ({ bozza: "Bozza", inviato: "Inviato", accettato: "Accettato", rifiutato: "Non accettato" } as Record<string, string>)[status ?? "bozza"]
    if (shelfId !== "ordini") return undefined
    const progress = orderProgress[slipId]
    if (progress?.requested != null && progress.received >= progress.requested) return "Ricevuto completo"
    if (status === "completato") return "Completato"
    if (progress?.received) return "Ricezione parziale"
    return status === "ordinato" ? "Ordinato" : "Da ordinare"
  }
  const filterOptions: { id: WorkflowFilter; label: string }[] = workflowCategory === "preventivi"
    ? [{ id: "in_corso", label: "In corso" }, { id: "accettati", label: "Accettati" }, { id: "non_accettati", label: "Non accettati" }]
    : [{ id: "in_corso", label: "In corso" }, { id: "completati", label: workflowCategory === repairShelfId ? "Completate" : "Completati" }]
  const filterTabs = workflowCategory && !isSearching ? (
    <div className="shrink-0 border-b border-border px-2 py-2 sm:px-3">
      <div className="fernot-list-filters">
        <div role="group" aria-label={`Stato ${workflowCategory === "preventivi" ? "preventivi" : workflowCategory === repairShelfId ? "riparazioni" : "ordini"}`} className="fernot-list-filter-options">
          {filterOptions.map((option) => <button key={option.id} type="button" aria-pressed={workflowFilter === option.id} onClick={() => setWorkflowFilter(option.id)} className="fernot-list-filter-button">{option.label}</button>)}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" variant={createdDateFilter === "all" ? "outline" : "default"} aria-label={createdDateFilter === "all" ? "Date, tutte le date" : "Date, filtro " + (createdDateFilter === "today" ? "Oggi" : createdDateFilter === "yesterday" ? "Ieri" : "L’altro ieri") + " attivo"} aria-pressed={createdDateFilter !== "all"} className="fernot-list-date-trigger">
              <CalendarDays aria-hidden="true" className="h-4 w-4"/><span>Date</span>
              {createdDateFilter !== "all" && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-current"/>}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuRadioGroup value={createdDateFilter} onValueChange={(value) => setCreatedDateFilter(value as CreatedDateFilter)}>
              <DropdownMenuRadioItem value="all">Tutte le date</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="today">Oggi</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="yesterday">Ieri</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="day_before_yesterday">L’altro ieri</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  ) : null

  if (visibleSlips.length === 0) return <div className="flex h-full min-h-0 flex-col bg-gradient-to-b from-transparent to-secondary/20">
    {filterTabs}
    <div className="flex flex-1 items-center justify-center p-8 text-center"><div>
      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-muted/50"><span className="text-3xl opacity-60">{isLoading ? "⏳" : searchQuery ? "🔍" : "📭"}</span></div>
      <p className="text-sm font-semibold text-foreground">{isLoading ? "Caricamento fogli…" : isSearching ? "Nessun risultato" : workflowCategory ? workflowFilter === "accettati" ? "Nessun preventivo accettato" : workflowFilter === "non_accettati" ? "Nessun preventivo non accettato" : workflowFilter === "completati" ? "Nessun ordine completato" : "Nessuna pratica in corso" : "Nessun foglio in questo scaffale"}</p>
      <p className="mt-1 text-xs text-muted-foreground">{isLoading ? "Sincronizzazione demo in corso" : isSearching ? "Prova un altro titolo, testo o numero di telefono" : workflowCategory ? "Le pratiche concluse sono disponibili nei filtri dedicati" : "Crea un nuovo foglio con +"}</p>
    </div></div>
  </div>

  return <div className="flex h-full min-h-0 flex-col">
    {filterTabs}
    <div className="fernot-list-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden" tabIndex={0} role="region" aria-label="Elenco schede">
      {visibleSlips.map((slip: Slip, index: number) => {
        const selected = activeSlipId === slip.id
        const repair = isRepairShelf(slip.shelfId, legacyRepairShelfIds)
        const status = repair ? slipStatuses[slip.id] === "completato" ? "Completata" : "In corso" : getWorkflowLabel(slip.id, slip.shelfId)
        const statusStyle = slip.shelfId === "preventivi"
          ? slipStatuses[slip.id] === "rifiutato" ? "fernot-status--rejected" : slipStatuses[slip.id] === "accettato" ? "fernot-status--accepted" : "fernot-status--pending"
          : status === "Ricezione parziale" ? "fernot-status--pending" : status === "Ricevuto completo" || status === "Completato" ? "fernot-status--accepted" : "fernot-status--ordered"
        const categoryStyle = slip.shelfId === "ordini" ? "fernot-category--order" : slip.shelfId === "clienti" ? "fernot-category--contact" : slip.shelfId === "preventivi" ? "fernot-category--quote" : "fernot-category--other"
        const hasCreatedOrder = slip.shelfId === "preventivi" && (slipLinks[slip.id] ?? []).some((peerId) => slipLinkCaptions[slip.id]?.[peerId] === "Ordine creato" && slips.some((peer) => peer.id === peerId && peer.shelfId === "ordini"))
        return <button key={slip.id} data-selected={selected} data-urgent={slip.isUrgent} onClick={() => { setActiveSlip(slip.id); onSlipSelect?.(slip) }} className={cn("fernot-slip-row group relative w-full border-b px-4 py-3.5 text-left transition-colors border-l-4", index === visibleSlips.length - 1 && "border-b-0")}>
          <div className="flex min-w-0 items-start gap-3">
            <SlipIcon shelfId={slip.shelfId} shelfIcon={shelves.find((shelf) => shelf.id === slip.shelfId)?.icon} linkColor={linkColors.get(slip.id)} className={selected ? "bg-primary/10" : "bg-muted/60"} />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-start gap-2">
                <h3 className="fernot-slip-title min-w-0 flex-1 break-words font-semibold leading-snug [overflow-wrap:anywhere] [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2]">{slip.title}</h3>
                {(["preventivi", "ordini", "clienti", "note"].includes(slip.shelfId)) && <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-background/80 px-1.5 py-1 text-[10px] font-medium leading-none text-muted-foreground" title={`Aggiornato ${formatRelativeTime(slip.updatedAt)}`}><Clock3 aria-hidden="true" className="h-3 w-3"/><span>{formatRelativeTime(slip.updatedAt)}</span></span>}
              </div>
                <p className="fernot-slip-summary mt-1 line-clamp-2 break-words text-xs leading-relaxed">{(repair ? [slip.repairBrand, slip.repairArticle, slip.repairFault].filter(Boolean).join(" · ") : "") || slip.content || "Foglio vuoto… ✏️"}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className={cn("fernot-list-badge", categoryStyle)}>{repair ? "Riparazioni" : getCategoryLabel(slip.shelfId)}</span>
                {!["preventivi", "ordini", "clienti", "note"].includes(slip.shelfId) && <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">🕐 {formatCompactRelativeTime(slip.updatedAt)}</span>}
                {status && <span className={cn("fernot-list-badge", statusStyle)}>{status}</span>}
                {hasCreatedOrder && <span className="fernot-list-badge fernot-status--ordered">Ordine creato</span>}
                {slipTasks[slip.id]?.dueDate && <span className="fernot-list-badge fernot-category--other">Scadenza {slipTasks[slip.id].dueDate}</span>}
                {slip.isUrgent && (repair || ["preventivi", "ordini", "note"].includes(slip.shelfId)) && <span className="fernot-list-badge fernot-status--rejected"><span aria-hidden="true">🔥</span> Urgente</span>}
              </div>
            </div>
          </div>
        </button>
      })}
    </div>
  </div>
}
