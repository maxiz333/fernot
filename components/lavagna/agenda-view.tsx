"use client"

import { useMemo, useState } from "react"
import { ChevronLeft, ChevronRight, CalendarDays, Check, RotateCcw, AlertTriangle, Trash2, Flame, CircleCheck, ListTodo } from "lucide-react"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { groupAgendaToday } from "@/lib/agenda-today"
import { SlipIcon } from "@/components/lavagna/slip-icon"
import { useSlipLinkColors } from "@/hooks/use-slip-link-colors"
import { cn } from "@/lib/utils"
import { useStore, type Slip } from "@/lib/store"

type Mode = "today" | "calendar" | "trash"
const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
const parseKey = (key: string) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d) }
const labels: Record<string, string> = { preventivi: "Preventivo", clienti: "Contatto", ordini: "Ordine articoli" }

export function AgendaView({ mode, onOpenSlip }: { mode: Mode; onOpenSlip: (slip: Slip) => void }) {
  const { slips, shelves, slipTasks, toggleSlipDone, trash, restoreSlip, emptyTrash } = useStore()
  const linkColors = useSlipLinkColors()
  const today = dateKey(new Date())
  const [month, setMonth] = useState(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1) })
  const [selectedDate, setSelectedDate] = useState(today)
  const [trashConfirmation, setTrashConfirmation] = useState<string[] | null>(null)
  const [trashBusy, setTrashBusy] = useState(false)
  const [trashResult, setTrashResult] = useState("")
  const confirmEmptyTrash = async () => {
    if (!trashConfirmation?.length || trashBusy) return
    setTrashBusy(true)
    try {
      const result = await emptyTrash(trashConfirmation)
      if (result.error) {
        setTrashResult(result.deleted
          ? `${result.deleted} eliminati. ${result.error} I fogli rimasti nel Cestino sono ancora recuperabili.`
          : result.error)
      } else {
        setTrashResult(result.retained
          ? `${result.deleted} eliminati; ${result.retained} non eliminati. I fogli rimasti nel Cestino sono ancora recuperabili.`
          : `${result.deleted} fogli eliminati definitivamente.`)
      }
    } catch { setTrashResult("Impossibile svuotare il Cestino. Riprova quando la connessione è disponibile.") }
    finally { setTrashConfirmation(null); setTrashBusy(false) }
  }
  const dayTasks = (key: string) => slips.filter((slip) => slipTasks[slip.id]?.dueDate === key)
  const sections = useMemo(() => groupAgendaToday(slips, slipTasks, today), [slips, slipTasks, today])

  const monthCells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1)
    const mondayOffset = (first.getDay() + 6) % 7
    const total = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    return [...Array(mondayOffset).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)] as (number | null)[]
  }, [month])

  if (mode === "trash") return <div className="h-full overflow-y-auto bg-background p-4 sm:p-6"><div className="mx-auto max-w-3xl space-y-5"><header><div className="flex items-center gap-2 text-primary"><Trash2 className="h-5 w-5" /><span className="text-sm font-semibold">Cestino · {trash.length}</span></div><h1 className="mt-1 text-2xl font-bold text-foreground">Fogli da ripristinare</h1><p className="mt-1 text-sm text-muted-foreground">Puoi ripristinare i fogli oppure svuotare il Cestino. I collegamenti tornano quando anche le schede collegate sono presenti.</p>
  {trash.length > 0 && <Button variant="outline" type="button" className="mt-3 min-h-11 gap-2 text-destructive" onClick={() => {setTrashResult("");setTrashConfirmation(trash.map(({ slip }) => slip.id))}}><Trash2 className="h-4 w-4" aria-hidden="true"/>Svuota cestino</Button>}
  {trashResult && <p role="status" className="mt-2 text-sm text-muted-foreground">{trashResult}</p>}
  </header>
  <AlertDialog open={trashConfirmation !== null} onOpenChange={(open) => {if (!open && !trashBusy) setTrashConfirmation(null)}}>
    <AlertDialogContent className="rounded-2xl">
      <AlertDialogHeader><AlertDialogTitle>Svuotare il Cestino?</AlertDialogTitle>
      <AlertDialogDescription>Eliminerai definitivamente {trashConfirmation?.length ?? 0} fogli. Non potrai ripristinarli.</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel disabled={trashBusy}>Annulla</AlertDialogCancel>
      <Button variant="destructive" type="button" disabled={trashBusy} onClick={() => void confirmEmptyTrash()}>{trashBusy ? "Eliminazione…" : "Elimina definitivamente"}</Button></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>{trash.length ? <div className="space-y-2">{trash.map(({ slip }) => <div key={slip.id} className="flex items-center gap-2 rounded-xl border border-border bg-card p-3"><button className="min-w-0 flex-1 text-left" onClick={() => { void (async () => { await restoreSlip(slip.id); onOpenSlip(slip) })() }} aria-label={`Ripristina e apri ${slip.title}`}><span className="block text-[11px] font-semibold text-primary">{label(slip)}</span><span className="block truncate text-sm font-medium">{slip.title}</span></button><Button className="min-h-10 shrink-0 gap-1 rounded-xl" variant="secondary" onClick={() => { void restoreSlip(slip.id) }}><RotateCcw className="h-4 w-4" />Ripristina</Button></div>)}</div> : <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">Il cestino è vuoto.</p>}</div></div>

  function label(slip: Slip) { return labels[slip.shelfId] ?? shelves.find((shelf) => shelf.id === slip.shelfId)?.name ?? "Foglio" }
  const dateText = (key: string) => new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long" }).format(parseKey(key))
  const row = (slip: Slip, overdue = false) => {
    const done = slipTasks[slip.id]?.isDone ?? false
    return <div key={slip.id} className={cn("flex min-w-0 items-center gap-2 rounded-xl border border-border bg-card px-3 py-1.5", done && "bg-card/50")}>
      <button className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpenSlip(slip)} aria-label={`Apri ${label(slip)}: ${slip.title}${linkColors.has(slip.id) ? ", foglio collegato" : ""}`}>
        {linkColors.has(slip.id) && <SlipIcon shelfId={slip.shelfId} shelfIcon={shelves.find((shelf) => shelf.id === slip.shelfId)?.icon} linkColor={linkColors.get(slip.id)} className="size-8 bg-muted/60 text-base" />}
        <span className="block min-w-0 flex-1">
        <span className="block text-[11px] font-semibold text-primary">{label(slip)}{overdue && !done ? " · Scaduto" : ""}</span>
        <span className={cn("block truncate text-sm font-medium", done && "text-muted-foreground line-through")}>{slip.title}</span>
        {slip.isUrgent && !done && <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-urgent"><Flame aria-hidden="true" className="h-3 w-3" />{slipTasks[slip.id]?.dueDate ? `Urgente · ${dateText(slipTasks[slip.id].dueDate!)}` : "Senza scadenza"}</span>}
        </span>
      </button>
      {(slipTasks[slip.id]?.dueDate || done) && <Button size="sm" variant={done ? "outline" : "secondary"} onClick={() => toggleSlipDone(slip.id)} className="min-h-11 min-w-11 shrink-0 gap-1 rounded-xl px-3" aria-label={done ? `Riattiva ${slip.title}` : `Segna completato ${slip.title}`}>
        {done ? <RotateCcw className="h-4 w-4" /> : <Check className="h-4 w-4" />}
        <span className="hidden sm:inline">{done ? "Riattiva" : "Fatto"}</span>
      </Button>}
    </div>
  }

  if (mode === "today") {
    const agendaSections = [
      { id: "overdue", title: "Scadute", icon: AlertTriangle, tone: "text-destructive bg-destructive/10", items: sections.overdue, empty: "Nessuna scadenza arretrata." },
      { id: "due", title: "Da fare oggi", icon: ListTodo, tone: "text-primary-foreground bg-primary", items: sections.dueToday, empty: "Nessuna attività per oggi." },
      { id: "urgent", title: "Urgenti", icon: Flame, tone: "text-urgent bg-urgent/10", items: sections.urgent, empty: "Nessuna altra urgenza." },
      { id: "done", title: "Completate", icon: CircleCheck, tone: "text-muted-foreground bg-secondary", items: sections.done, empty: "Nessun foglio completato." },
    ]
    return <div className="h-full overflow-y-auto bg-background px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-3xl space-y-3">
        <header className="px-1 pb-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-primary"><CalendarDays aria-hidden="true" className="h-4 w-4" /> Oggi</div>
          <h1 className="mt-1 text-2xl font-bold capitalize tracking-tight text-foreground">{dateText(today)}</h1>
        </header>
        {agendaSections.map(({ id, title, icon: Icon, tone, items, empty }) => <section key={id} aria-labelledby={`agenda-${id}`} className={cn("rounded-2xl border border-border bg-card/40 p-2.5 sm:p-3", id === "done" && "bg-transparent")}>
          <div className="flex items-center gap-2 px-1 pb-1">
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", tone)}><Icon aria-hidden="true" className="size-4" /></span>
            <h2 id={`agenda-${id}`} className={cn("flex-1 text-sm font-bold", id === "done" && "text-muted-foreground")}>{title}</h2>
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums", tone)} aria-label={`${items.length} fogli`}>{items.length}</span>
          </div>
          {items.length > 0 ? <div className="mt-1.5 space-y-1.5">{items.map((slip) => row(slip, id === "overdue"))}</div> : <p className="px-1 pt-0.5 text-xs text-muted-foreground">{empty}</p>}
        </section>)}
      </div>
    </div>
  }

  const selectedTasks = dayTasks(selectedDate)
  return <div className="h-full overflow-y-auto bg-background p-4 sm:p-6">
    <div className="mx-auto max-w-3xl space-y-5">
      <header><div className="flex items-center gap-2 text-primary"><CalendarDays className="h-5 w-5" /><span className="text-sm font-semibold">Calendario</span></div><h1 className="mt-1 text-2xl font-bold text-foreground">Scadenze dei fogli</h1></header>
      <div className="rounded-2xl border border-border bg-card p-3 sm:p-5">
        <div className="mb-4 flex items-center justify-between"><Button variant="outline" size="icon" className="min-h-10 min-w-10 rounded-xl" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Mese precedente"><ChevronLeft className="h-4 w-4" /></Button><h2 className="text-base font-bold capitalize">{new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(month)}</h2><Button variant="outline" size="icon" className="min-h-10 min-w-10 rounded-xl" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Mese successivo"><ChevronRight className="h-4 w-4" /></Button></div>
        <div className="grid grid-cols-7 gap-1 text-center">{["L", "M", "M", "G", "V", "S", "D"].map((day, i) => <span key={`${day}-${i}`} className="py-2 text-xs font-semibold text-muted-foreground">{day}</span>)}{monthCells.map((day, i) => {
          if (!day) return <span key={`empty-${i}`} />
          const key = dateKey(new Date(month.getFullYear(), month.getMonth(), day))
          const count = dayTasks(key).length
          return <button key={key} onClick={() => setSelectedDate(key)} aria-pressed={selectedDate === key} aria-label={`${day}${count ? `, ${count} fogli` : ""}`} className={cn("relative flex min-h-11 flex-col items-center justify-center rounded-xl text-sm font-medium hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", selectedDate === key && "bg-primary text-primary-foreground hover:bg-primary", key === today && selectedDate !== key && "border border-primary text-primary")}>
            {day}<span className="mt-0.5 h-1.5">{count > 0 && <i className={cn("block h-1.5 w-1.5 rounded-full", selectedDate === key ? "bg-primary-foreground" : "bg-accent")} />}</span>
          </button>
        })}</div>
      </div>
      <section className="space-y-2"><h2 className="text-sm font-bold capitalize">{dateText(selectedDate)}</h2>{selectedTasks.length ? selectedTasks.map((slip) => row(slip)) : <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">Nessun foglio con scadenza in questa data.</p>}</section>
    </div>
  </div>
}
