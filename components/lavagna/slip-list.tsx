"use client"

import { useEffect, useMemo, useState } from "react"
import { useStore, isWorkflowClosed, type Slip } from "@/lib/store"
import { cn } from "@/lib/utils"
import { Clock3 } from "lucide-react"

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

interface SlipListProps { onSlipSelect?: () => void }
type WorkflowFilter = "in_corso" | "accettati" | "non_accettati" | "completati"
type CreatedDateFilter = "all" | "today" | "yesterday"
const localDateKey = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`

export function SlipList({ onSlipSelect }: SlipListProps) {
  const { activeSlipId, setActiveSlip, getFilteredSlips, shelves, searchQuery, isLoading, slipStatuses, orderProgress, slipTasks, slipLinks, slipLinkCaptions, slips, activeSidebarShelfId } = useStore()
  const [workflowFilter, setWorkflowFilter] = useState<WorkflowFilter>("in_corso")
  const [createdDateFilter, setCreatedDateFilter] = useState<CreatedDateFilter>("all")
  const filteredSlips = getFilteredSlips()
  const workflowCategory = activeSidebarShelfId === "preventivi" || activeSidebarShelfId === "ordini" ? activeSidebarShelfId : null
  useEffect(() => { setWorkflowFilter("in_corso"); setCreatedDateFilter("all") }, [workflowCategory])
  const visibleSlips = useMemo(() => {
    const now = new Date()
    const todayKey = localDateKey(now)
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    const targetDate = createdDateFilter === "today" ? todayKey : createdDateFilter === "yesterday" ? localDateKey(yesterday) : null
    let results = targetDate ? filteredSlips.filter((slip) => localDateKey(slip.createdAt) === targetDate) : filteredSlips
    if (!workflowCategory) return results.filter((slip) => !isWorkflowClosed(slip, slipStatuses, orderProgress))
    if (workflowCategory === "preventivi") {
      results = results.filter((slip) => slip.shelfId === "preventivi")
      if (workflowFilter === "accettati") return results.filter((slip) => slipStatuses[slip.id] === "accettato")
      if (workflowFilter === "non_accettati") return results.filter((slip) => slipStatuses[slip.id] === "rifiutato")
      return results.filter((slip) => slipStatuses[slip.id] !== "accettato" && slipStatuses[slip.id] !== "rifiutato")
    }
    results = results.filter((slip) => slip.shelfId === "ordini")
    return workflowFilter === "completati"
      ? results.filter((slip) => isWorkflowClosed(slip, slipStatuses, orderProgress))
      : results.filter((slip) => !isWorkflowClosed(slip, slipStatuses, orderProgress))
  }, [filteredSlips, workflowCategory, workflowFilter, createdDateFilter, slipStatuses, orderProgress])

  const getShelfName = (shelfId: string) => shelves.find((s) => s.id === shelfId)?.name || "Sconosciuto"
  const getShelfEmoji = (shelfId: string) => shelfId === "preventivi" ? "📈" : shelfId === "note" ? "📝" : ({ package: "📦", users: "👥", folder: "📁" } as Record<string, string>)[shelves.find((s) => s.id === shelfId)?.icon || ""] || "📁"
  const getCategoryLabel = (shelfId: string) => shelfId === "ordini" ? "Ordine articoli" : shelfId === "clienti" ? "Contatto" : shelfId === "preventivi" ? "Preventivo" : getShelfName(shelfId)
  const getWorkflowLabel = (slipId: string, shelfId: string) => {
    const status = slipStatuses[slipId]
    if (shelfId === "preventivi") return ({ bozza: "Bozza", inviato: "Inviato", accettato: "Accettato", rifiutato: "Non accettato" } as Record<string, string>)[status ?? "bozza"]
    const progress = orderProgress[slipId]
    if (progress?.requested != null && progress.received >= progress.requested) return "Ricevuto completo"
    if (status === "completato") return "Completato"
    if (progress?.received) return "Ricezione parziale"
    return status === "ordinato" ? "Ordinato" : "Da ordinare"
  }
  const filterOptions: { id: WorkflowFilter; label: string }[] = workflowCategory === "preventivi"
    ? [{ id: "in_corso", label: "In corso" }, { id: "accettati", label: "Accettati" }, { id: "non_accettati", label: "Non accettati" }]
    : [{ id: "in_corso", label: "In corso" }, { id: "completati", label: "Completati" }]
  const filterTabs = workflowCategory ? (
    <div className="shrink-0 border-b border-border px-1 py-2 sm:px-3">
      <div className="max-w-full overflow-x-auto overscroll-x-contain">
        <div role="group" aria-label={`Filtro ${workflowCategory === "preventivi" ? "preventivi" : "ordini"}`} className="flex w-max min-w-max flex-nowrap items-center gap-1">
          {filterOptions.map((option) => <button key={option.id} type="button" aria-pressed={workflowFilter === option.id} onClick={() => setWorkflowFilter(option.id)} className={cn("min-h-9 shrink-0 whitespace-nowrap rounded-lg border px-1.5 text-[10px] font-semibold transition-colors sm:px-2 sm:text-xs", workflowFilter === option.id ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground")}>{option.label}</button>)}
          <label className="inline-flex min-h-9 shrink-0 flex-nowrap items-center gap-1 text-[10px] font-semibold text-muted-foreground sm:text-xs"><span className="whitespace-nowrap">Date</span><select aria-label="Data di creazione" value={createdDateFilter} onChange={(event) => setCreatedDateFilter(event.target.value as CreatedDateFilter)} className="h-9 w-[6.5rem] min-w-[6.5rem] shrink-0 rounded-lg border border-input bg-background px-1.5 text-[10px] font-medium text-foreground sm:w-[8.5rem] sm:min-w-[8.5rem] sm:px-2 sm:text-xs"><option value="all">Tutte le date</option><option value="today">Oggi</option><option value="yesterday">Ieri</option></select></label>
        </div>
      </div>
    </div>
  ) : null

  if (visibleSlips.length === 0) return <div className="flex h-full min-h-0 flex-col bg-gradient-to-b from-transparent to-secondary/20">
    {filterTabs}
    <div className="flex flex-1 items-center justify-center p-8 text-center"><div>
      <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-muted/50"><span className="text-3xl opacity-60">{isLoading ? "⏳" : searchQuery ? "🔍" : "📭"}</span></div>
      <p className="text-sm font-semibold text-foreground">{isLoading ? "Caricamento fogli…" : workflowCategory ? workflowFilter === "accettati" ? "Nessun preventivo accettato" : workflowFilter === "non_accettati" ? "Nessun preventivo non accettato" : workflowFilter === "completati" ? "Nessun ordine completato" : "Nessuna pratica in corso" : searchQuery ? "Nessun risultato in corso" : "Nessun foglio in questo scaffale"}</p>
      <p className="mt-1 text-xs text-muted-foreground">{isLoading ? "Sincronizzazione demo in corso" : searchQuery ? "Prova un altro testo oppure cambia filtro" : workflowCategory ? "Le pratiche concluse sono disponibili nei filtri dedicati" : "Crea un nuovo foglio con +"}</p>
    </div></div>
  </div>

  return <div className="flex h-full min-h-0 flex-col">
    {filterTabs}
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      {visibleSlips.map((slip: Slip, index: number) => {
        const selected = activeSlipId === slip.id
        const status = getWorkflowLabel(slip.id, slip.shelfId)
        const statusStyle = slip.shelfId === "preventivi"
          ? slipStatuses[slip.id] === "rifiutato" ? "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" : slipStatuses[slip.id] === "accettato" ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
          : status === "Ricezione parziale" ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100" : status === "Ricevuto completo" || status === "Completato" ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" : "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200"
        const hasCreatedOrder = slip.shelfId === "preventivi" && (slipLinks[slip.id] ?? []).some((peerId) => slipLinkCaptions[slip.id]?.[peerId] === "Ordine creato" && slips.some((peer) => peer.id === peerId && peer.shelfId === "ordini"))
        return <button key={slip.id} onClick={() => { setActiveSlip(slip.id); onSlipSelect?.() }} className={cn("group relative w-full border-b border-border px-4 py-3.5 text-left transition-colors", selected ? "border-l-4 border-l-primary bg-primary/5" : "border-l-4 border-l-transparent hover:bg-muted/50", slip.isUrgent && "bg-urgent/5 hover:bg-urgent/10", index === visibleSlips.length - 1 && "border-b-0")}>
          <div className="flex min-w-0 items-start gap-3">
            <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg", selected ? "bg-primary/10" : "bg-muted/60")}>{getShelfEmoji(slip.shelfId)}</div>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-start gap-2">
                <h3 className={cn("min-w-0 flex-1 break-words font-semibold leading-snug [overflow-wrap:anywhere] [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2]", selected ? "text-foreground" : "text-foreground")}>{slip.title}</h3>
                {(["preventivi", "ordini"].includes(slip.shelfId)) && <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-background/80 px-1.5 py-1 text-[10px] font-medium leading-none text-muted-foreground" title={`Aggiornato ${formatRelativeTime(slip.updatedAt)}`}><Clock3 aria-hidden="true" className="h-3 w-3"/><span>{formatRelativeTime(slip.updatedAt)}</span></span>}
              </div>
              <p className="mt-1 line-clamp-2 break-words text-xs leading-relaxed text-muted-foreground">{slip.content || "Foglio vuoto… ✏️"}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className={cn("inline-flex min-h-6 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold", slip.shelfId === "ordini" ? "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200" : slip.shelfId === "clienti" ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" : slip.shelfId === "preventivi" ? "border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-200" : "border-border bg-secondary text-secondary-foreground")}>{getCategoryLabel(slip.shelfId)}</span>
                {!["preventivi", "ordini"].includes(slip.shelfId) && <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">🕐 {formatCompactRelativeTime(slip.updatedAt)}</span>}
                {status && <span className={cn("inline-flex min-h-6 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold", statusStyle)}>{status}</span>}
                {hasCreatedOrder && <span className="inline-flex min-h-6 items-center rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-foreground">Ordine creato</span>}
                {slipTasks[slip.id]?.dueDate && <span className="inline-flex min-h-6 items-center rounded-full border border-border bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground">Scadenza {slipTasks[slip.id].dueDate}</span>}
                {slip.isUrgent && ["preventivi", "ordini", "note"].includes(slip.shelfId) && <span className="inline-flex min-h-6 items-center gap-1 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"><span aria-hidden="true">🔥</span> Urgente</span>}
              </div>
            </div>
          </div>
        </button>
      })}
    </div>
  </div>
}
