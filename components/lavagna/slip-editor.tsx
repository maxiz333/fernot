"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { SlipPrintButton } from "@/components/lavagna/slip-print-button"
import { slipPrintHeading, slipPrintLogo, type SlipPrintFields } from "@/lib/slip-print-pdf"
import { QuoteLines } from "@/components/lavagna/quote-lines"
import { companyPrintLines, quoteBand, quoteBandWidth, quoteBandHeight, filledQuoteLines, printQuoteDate, quoteHeaders, quoteLinePrintCells, readQuoteLines } from "@/lib/slip-quote"
import type { CSSProperties } from "react"
import { slipLinkPalette } from "@/lib/slip-link-colors"
import { isRepairShelf, repairShelfId, repairLimits, repairTitle } from "@/lib/slip-repair"
import { useStore, type Slip } from "@/lib/store"
import { reviewSlipSync } from "@/lib/slip-sync-review"
import { getLocalOperatorName } from "@/lib/operator-local"
import { isValidPhoneNumber, labeledPhoneFromSlip, normalizePhoneNumber } from "@/lib/contact-utils"
import { parseSlipNoteHints } from "@/lib/note-hints"
import { SlipIcon } from "@/components/lavagna/slip-icon"
import { useSlipLinkColors } from "@/hooks/use-slip-link-colors"
import { cn } from "@/lib/utils"
import { it } from "date-fns/locale"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { getSlipListEdit } from "@/lib/slip-list-edit"
import { Trash2, X, Link2, Unlink, Search, ShoppingBasket, UserRound, Check, ChevronDown, ChevronUp, Flame } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
}

function formatHistoryDate(value: Date | number): string {
  const date = value instanceof Date ? value : new Date(value)
  if (!Number.isFinite(date.getTime())) return "Data non disponibile"
  return new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
}

function fieldValue(content: string, labels: string[]): string {
  const normalized = labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"))
  const pattern = new RegExp(`^[ \\t]*(?:${normalized.join("|")})[ \\t]*:[ \\t]*(.+?)[ \\t]*$`, "im")
  return content.match(pattern)?.[1]?.trim() ?? ""
}

function replaceField(content: string, labels: string[], label: string, value: string): string {
  const escaped = labels.map((item) => item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"))
  const pattern = new RegExp(`^([ \\t]*(?:${escaped.join("|")})[ \\t]*:)[ \\t]*.*$`, "im")
  if (pattern.test(content)) return content.replace(pattern, `$1 ${value}`)
  return `${content}${content && !content.endsWith("\n") ? "\n" : ""}${label}: ${value}`
}

function categoryFor(slip: Slip, shelves: { id: string; name: string }[]): string {
  const names: Record<string, string> = { preventivi: "Preventivo", clienti: "Contatto", ordini: "Ordine articoli" }
  return names[slip.shelfId] ?? shelves.find((shelf) => shelf.id === slip.shelfId)?.name ?? "Foglio"
}

const reviewFieldNames = { dueDate: "Scadenza", status: "Stato", isDone: "Completata", requested: "Quantità richiesta", received: "Quantità ricevuta" }
const reviewStatusNames: Record<string, string> = { in_corso: "In corso", completato: "Completato", bozza: "Bozza", inviato: "Inviato", accettato: "Accettato", rifiutato: "Non accettato", da_ordinare: "Da ordinare", ordinato: "Ordinato" }
function formatReviewValue(value: string | number | boolean | null) {
  if (value === null) return "nessun valore"
  if (typeof value === "boolean") return value ? "sì" : "no"
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value.split("-").reverse().join("/")
  return typeof value === "string" ? reviewStatusNames[value] ?? value : String(value)
}

export function SlipEditor({ onOpenLinked, focusTitleId, onTitleFocusHandled }: { onOpenLinked: (id: string, shelfId: string) => void; focusTitleId: string | null; onTitleFocusHandled: (id: string) => void }) {
  const {
    slips,
    slipOrigins,
    quoteUndoRecords,
    activeSlipId,
    activeSidebarShelfId,
    isReadOnly,
    updateSlip,
    saveSlip,
    removeSlip,
    setActiveSlip,
    shelves,
    isSaving,
    lastSavedAt,
    syncError,
    syncReadError,
    pendingSlipEdits,
    pendingSlipMeta,
    pendingOrderProgress,
    allSlips,
    resolveSlipSync,
    addSlip,
    slipLinks,
    slipLinkCaptions,
    linkSlipsTogether,
    labelSlipLink,
    unlinkSlips,
    slipTasks,
    setSlipDueDate,
    slipStatuses,
    setSlipStatus,
    flushSlipMeta,
    orderProgress,
    setOrderProgress,
    transformQuoteToOrder,
    undoQuoteToOrder,
    draftContactInfo,
    legacyRepairShelfIds,
    ensureDraftContact,
    structuredQuantities,
    setStructuredQuantity,
    setDraftContactField,
    prefillDraftContact,
    linkDraftContact,
  } = useStore()

  const [linkDialogOpen, setLinkDialogOpen] = useState(false)
  const [conversionDialogOpen, setConversionDialogOpen] = useState(false)
  const [undoConfirmationOpen, setUndoConfirmationOpen] = useState(false)
  const [linkSearch, setLinkSearch] = useState("")
  const [organizeOpen, setOrganizeOpen] = useState(false)
  const [contactPanelOpen, setContactPanelOpen] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  const emailTimer = useRef<{ id: string; timer: number } | null>(null)
  const [selectedLinkIds, setSelectedLinkIds] = useState<string[]>([])
  const [linkSelectionError, setLinkSelectionError] = useState<string | null>(null)
  const [relatedBusy, setRelatedBusy] = useState(false)
  const [relatedError, setRelatedError] = useState<string | null>(null)
  const [contactChoiceMode, setContactChoiceMode] = useState<"ordine" | null>(null)
  const [contactSaveMessage, setContactSaveMessage] = useState<string | null>(null)
  const [noteHintMessage, setNoteHintMessage] = useState<string | null>(null)
  const [suggestedDueDate, setSuggestedDueDate] = useState<string | null>(null)
  const [suggestedQuantity, setSuggestedQuantity] = useState<number | null>(null)
  const [authorNames, setAuthorNames] = useState<{ creator: string; transformer: string }>({ creator: "", transformer: "" })
  const [orderProgressDraft, setOrderProgressDraft] = useState<{ id: string; requested: string; received: string; dirty: boolean } | null>(null)
  const orderProgressDraftRef = useRef(orderProgressDraft)
  const orderProgressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const contactBusyRef = useRef(false)
  const conversionBusyRef = useRef(false)

  const activeSlip = slips.find((s) => s.id === activeSlipId)
  const activeShelf = shelves.find((s) => s.id === activeSlip?.shelfId)
  const emptyShelf = shelves.find((s) => s.id === activeSidebarShelfId)
  const quoteConversionAt = activeSlip && activeShelf?.id === "ordini"
    ? quoteUndoRecords[activeSlip.id]?.convertedAt
    : undefined
  const conversionDate = quoteConversionAt === undefined ? null : new Date(quoteConversionAt)
  const hasConversionDate = Boolean(conversionDate && Number.isFinite(conversionDate.getTime()))
  const titleRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLTextAreaElement>(null)
  const autosaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const metaAutosaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flushOrderProgressDraft = useCallback((id?: string) => {
    const draft = orderProgressDraftRef.current
    if (!draft || !draft.dirty || (id && draft.id !== id)) return
    if (orderProgressTimerRef.current) { clearTimeout(orderProgressTimerRef.current); orderProgressTimerRef.current = null }
    const requested = draft.requested.trim() === "" ? null : Number(draft.requested)
    const received = draft.received.trim() === "" ? 0 : Number(draft.received)
    void setOrderProgress(draft.id, {
      requested: requested === null || !Number.isFinite(requested) ? null : requested,
      received: Number.isFinite(received) ? received : 0,
    })
    const flushed = { ...draft, dirty: false }
    orderProgressDraftRef.current = flushed
    setOrderProgressDraft((current) => current?.id === draft.id ? flushed : current)
    try { window.localStorage.removeItem(`fernot-order-progress-draft-${draft.id}`) } catch { /* the store queue remains durable when possible */ }
  }, [setOrderProgress])

  const changeOrderProgressDraft = useCallback((field: "requested" | "received", value: string) => {
    const current = orderProgressDraftRef.current
    if (!current) return
    const next = { ...current, [field]: value, dirty: true }
    orderProgressDraftRef.current = next
    setOrderProgressDraft(next)
    try { window.localStorage.setItem(`fernot-order-progress-draft-${next.id}`, JSON.stringify({ requested: next.requested, received: next.received })) } catch { /* retain the current input in memory */ }
    if (orderProgressTimerRef.current) clearTimeout(orderProgressTimerRef.current)
    orderProgressTimerRef.current = setTimeout(() => flushOrderProgressDraft(next.id), 1000)
  }, [flushOrderProgressDraft])

  useEffect(() => {
    setAuthorNames({
      creator: getLocalOperatorName(activeSlip?.createdByOperatorId) ?? "",
      transformer: getLocalOperatorName(activeSlip?.transformedByOperatorId) ?? "",
    })
  }, [activeSlip?.id, activeSlip?.createdByOperatorId, activeSlip?.transformedByOperatorId])

  const queueAutosave = useCallback(
    (slipId: string) => {
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
      }
      autosaveTimeoutRef.current = setTimeout(() => {
        autosaveTimeoutRef.current = null
        void saveSlip(slipId)
      }, 1000)
    },
    [saveSlip]
  )

  const flushAutosave = useCallback(
    (slipId: string) => {
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
        autosaveTimeoutRef.current = null
      }
      void saveSlip(slipId)
    },
    [saveSlip]
  )

  const queueMetaAutosave = useCallback((slipId: string) => {
    if (metaAutosaveTimeoutRef.current) clearTimeout(metaAutosaveTimeoutRef.current)
    metaAutosaveTimeoutRef.current = setTimeout(() => {
      metaAutosaveTimeoutRef.current = null
      void flushSlipMeta(slipId)
    }, 1000)
  }, [flushSlipMeta])

  const flushMetaAutosave = useCallback((slipId: string) => {
    if (metaAutosaveTimeoutRef.current) { clearTimeout(metaAutosaveTimeoutRef.current); metaAutosaveTimeoutRef.current = null }
    void flushSlipMeta(slipId)
  }, [flushSlipMeta])

  const handleTitleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!activeSlipId || isReadOnly) return
      void updateSlip(activeSlipId, { title: e.target.value }, { persist: false })
      queueAutosave(activeSlipId)
    },
    [activeSlipId, isReadOnly, queueAutosave, updateSlip]
  )

  const handleContentChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      if (!activeSlipId || isReadOnly) return
      void updateSlip(activeSlipId, { content: e.target.value }, { persist: false })
      queueAutosave(activeSlipId)
    },
    [activeSlipId, isReadOnly, queueAutosave, updateSlip]
  )

  const handleNoteBlur = () => {
    if (!activeSlipId || isReadOnly || !activeSlip) return
    flushAutosave(activeSlipId)
    const hints = parseSlipNoteHints(activeSlip.content)
    const messages: string[] = []
    if (hints.ambiguousDate) messages.push("Più date o una data non chiara: nessuna scadenza è stata applicata.")
    if (hints.ambiguousQuantity) messages.push("Più quantità trovate: nessuna quantità è stata applicata.")
    if (hints.ambiguousContact) messages.push("Nome o recapito ambiguo: nessun contatto creato dalla nota.")
    if (hints.name || hints.phone) {
      prefillDraftContact(activeSlipId, { name: hints.name, phone: hints.phone })
      if (!hints.name || !hints.phone) messages.push("Ho trovato un dato di contatto; completa l'altro campo per collegarlo.")
      else if (!hints.ambiguousContact) void saveDraftContact()
    }
    if (hints.dueDate) {
      const { allSlips, pendingSlipMeta } = useStore.getState()
      const fields = pendingSlipMeta[activeSlipId]?.fields
      const confirmed = allSlips.find((slip) => slip.id === activeSlipId)?.appMeta
      const manuallyCleared = fields?.dueDate === null || (fields?.dueDate === undefined && confirmed?.dueDate === null)
      if (!taskMeta?.dueDate && !manuallyCleared && activeSlip.shelfId !== "clienti") { void setSlipDueDate(activeSlipId, hints.dueDate); queueMetaAutosave(activeSlipId) }
      else if (!manuallyCleared && activeSlip.shelfId !== "clienti" && taskMeta?.dueDate !== hints.dueDate) setSuggestedDueDate(hints.dueDate)
    }
    if (hints.requestedQuantity !== undefined && activeSlip.shelfId === "ordini") {
      if (progress.requested === null) setOrderProgress(activeSlipId, { requested: hints.requestedQuantity })
      else if (progress.requested !== hints.requestedQuantity) setSuggestedQuantity(hints.requestedQuantity)
    }
    setNoteHintMessage(messages.length ? messages.join(" ") : null)
  }



  const handleDelete = () => {
    if (!activeSlipId) return
    void removeSlip(activeSlipId)
    setActiveSlip(null)
  }

  const handleCloseSlip = () => {
    if (activeSlipId && !isReadOnly) {
      flushAutosave(activeSlipId)
    }
    setActiveSlip(null)
  }

  useLayoutEffect(() => {
    if (activeSlip && activeSlip.id === focusTitleId && titleRef.current && !isReadOnly) {
      titleRef.current.focus()
    }
  }, [activeSlip?.id, focusTitleId, isReadOnly])

  const isRepair = isRepairShelf(activeSlip?.shelfId, legacyRepairShelfIds)
  const titleDefault = isRepair ? repairTitle : activeSlip?.shelfId === "preventivi" && activeSlip.type === "preventivo"
    ? "Nuovo Preventivo"
    : activeSlip?.shelfId === "ordini" ? "Nuovo Ordine Articoli" : activeSlip?.shelfId === "clienti" ? "Nuovo Contatto" : activeSlip?.shelfId === "note" ? "Nuovo Foglio" : null
  const handleTitleBlur = () => {
    if (!activeSlip || isReadOnly) return
    if (focusTitleId === activeSlip.id && !activeSlip.title.trim() && titleDefault) {
      void updateSlip(activeSlip.id, { title: titleDefault }, { persist: false })
    }
    onTitleFocusHandled(activeSlip.id)
  }

  useEffect(() => {
    return () => {
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
      }
    }
  }, [])

  const hasPendingSave = !!activeSlipId && Boolean(
    Object.keys(pendingSlipEdits[activeSlipId]?.fields ?? {}).length
    || pendingSlipMeta[activeSlipId]
    || pendingOrderProgress[activeSlipId]
  )
  const hasConflict = !!activeSlipId && Boolean(pendingSlipMeta[activeSlipId]?.conflict || pendingOrderProgress[activeSlipId]?.conflict)
  const review = activeSlipId && hasConflict ? reviewSlipSync(allSlips.find((row) => row.id === activeSlipId), pendingSlipMeta[activeSlipId], pendingOrderProgress[activeSlipId], legacyRepairShelfIds) : null
  const repairDateReview = isRepair && review?.meta.length === 1 && review.meta[0].key === "dueDate" && review.progress.length === 0 ? review.meta[0] : null
  const hasSyncProblem = Boolean(syncError || syncReadError || (hasConflict && !repairDateReview))
  const awaitingSave = isSaving || hasPendingSave
  const saveStatusText = hasSyncProblem
    ? hasConflict && !repairDateReview ? "Versioni diverse" : "Salvataggio non confermato"
    : repairDateReview ? "Conferma la data" : isSaving ? "Salvataggio…" : hasPendingSave ? "In attesa di sincronizzazione" : "Sincronizzato"
  const saveStatusDotClass = hasSyncProblem ? "bg-destructive" : awaitingSave ? "bg-amber animate-pulse" : "bg-success"
  const saveStatusClass = hasSyncProblem ? "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" : awaitingSave ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100" : "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
  const [reviewMessage, setReviewMessage] = useState<{ id: string; text: string } | null>(null)
  const applyReview = async (choice: "remote" | "local") => {
    if (!activeSlipId || !review) return
    const accepted = await resolveSlipSync(activeSlipId, review, choice)
    setReviewMessage(accepted ? null : { id: activeSlipId, text: "La scelta non è stata applicata. Controlla la connessione o confronta i valori aggiornati." })
  }
  const categoryLabel = isRepair ? "Riparazione" : activeShelf?.id === "ordini" ? "Ordine articoli" : activeShelf?.id === "clienti" ? "Contatto" : activeShelf?.id === "preventivi" ? "Preventivo" : activeShelf?.name || "Generale"
  const taskMeta = activeSlip ? slipTasks[activeSlip.id] : undefined
  const storedProgress = activeSlip ? orderProgress[activeSlip.id] ?? { requested: null, received: 0 } : { requested: null, received: 0 }
  const progress = activeSlip && activeSlip.shelfId === "ordini" && orderProgressDraft?.id === activeSlip.id
    ? { requested: orderProgressDraft.requested.trim() === "" ? null : Number(orderProgressDraft.requested), received: orderProgressDraft.received.trim() === "" ? 0 : Number(orderProgressDraft.received) }
    : storedProgress
  const receiptStatus = progress.requested === null ? "Quantità da definire" : progress.received >= progress.requested ? "Ricevuto completo" : progress.received > 0 ? "Ricezione parziale" : "In attesa di ricezione"
  const linkColors = useSlipLinkColors()
  const linkedSlips = useMemo(() => activeSlip ? [...new Set(slipLinks[activeSlip.id] ?? [])].flatMap((id) => {
    const linked = id !== activeSlip.id && slips.find((slip) => slip.id === id)
    return linked ? [linked] : []
  }) : [], [activeSlip, slipLinks, slips])
  const groupColor = activeSlip ? linkColors.get(activeSlip.id) : undefined
  const groupPalette = groupColor ? slipLinkPalette[groupColor.paletteIndex] : undefined
  const [calendarSlipId, setCalendarSlipId] = useState<string | null>(null)
  const calendarDate = taskMeta?.dueDate ? new Date(taskMeta.dueDate + "T12:00:00") : undefined
  const selectedCalendarDate = calendarDate && Number.isFinite(calendarDate.getTime()) ? calendarDate : undefined
  const changeCalendarDate = (date: Date | null) => {
    if (!activeSlipId || isReadOnly) return
    const key = date ? [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-") : null
    void setSlipDueDate(activeSlipId, key, repairDateReview ? { online: typeof repairDateReview.remote === "string" ? repairDateReview.remote : null } : undefined)
    queueMetaAutosave(activeSlipId)
    setCalendarSlipId(null)
  }
  const calendarControl = activeSlip ? (
              <Popover key={activeSlip.id} open={calendarSlipId === activeSlip.id} onOpenChange={(open) => setCalendarSlipId(open ? activeSlip.id : null)}>
                <PopoverTrigger asChild>
                  <button type="button" className={cn("fernot-compact-date-wrap", isReadOnly && "opacity-50", repairDateReview && "ring-1 ring-amber-500")} disabled={isReadOnly} aria-label={repairDateReview ? "Scadenza da confermare" : "Scadenza o promemoria"} title="Scadenza / promemoria">
                    <span aria-hidden="true">📅</span>
                    {taskMeta?.dueDate && <time dateTime={taskMeta.dueDate}>{taskMeta.dueDate.slice(8, 10)}/{taskMeta.dueDate.slice(5, 7)}/{taskMeta.dueDate.slice(2, 4)}</time>}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" aria-label="Calendario scadenza" className="w-auto max-w-[calc(100vw-1rem)] p-1">
                  {repairDateReview && <p className="max-w-72 px-3 py-2 text-xs">Scadenza online: {formatReviewValue(repairDateReview.remote)}. Su questo dispositivo: {formatReviewValue(repairDateReview.local)}. Tocca la data che vuoi tenere.</p>}
                  <Calendar mode="single" locale={it} defaultMonth={selectedCalendarDate} selected={repairDateReview ? undefined : selectedCalendarDate} onSelect={(date) => changeCalendarDate(date ?? null)} />
                  {(taskMeta?.dueDate || repairDateReview?.remote) && <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => changeCalendarDate(null)}>Rimuovi data</Button>}
                </PopoverContent>
              </Popover>
  ) : null
  const existingContacts = linkedSlips.filter((slip) => slip.shelfId === "clienti")
  const draftContact = activeSlip ? draftContactInfo[activeSlip.id] : undefined
  const isContact = activeSlip?.shelfId === "clienti"
  const isWorkSlip = activeSlip?.shelfId === "preventivi" || activeSlip?.shelfId === "ordini"
  const isNoteSlip = activeSlip?.shelfId === "note"
  const canUseContactPanel = isWorkSlip || isNoteSlip || isContact || isRepair
  const canAttachContact = isWorkSlip || isNoteSlip || isRepair
  const linkedWorkContact = canAttachContact
    ? existingContacts.find((contact) => contact.id === draftContact?.contactId) ?? (existingContacts.length === 1 ? existingContacts[0] : undefined)
    : undefined
  const linkedWorkContactDraft = linkedWorkContact ? draftContactInfo[linkedWorkContact.id] : undefined
  const linkedWorkContactName = linkedWorkContact ? linkedWorkContactDraft?.name || fieldValue(linkedWorkContact.content, ["Nome", "Nome e cognome"]) || linkedWorkContact.title : ""
  const linkedWorkContactPhone = linkedWorkContact ? linkedWorkContactDraft?.phone || fieldValue(linkedWorkContact.content, ["Telefono", "Cellulare", "Recapito"]) : ""
  const contactName = activeSlip?.contactNameOverride ?? (linkedWorkContactName || draftContact?.name || fieldValue(activeSlip?.content ?? "", ["Nome", "Nome e cognome", "Cliente"]))
  const contactSummaryName = canAttachContact && existingContacts.length > 1 && !linkedWorkContact ? `${existingContacts.length} contatti collegati` : contactName
  const contactPhone = activeSlip?.contactPhoneOverride ?? (linkedWorkContactPhone || draftContact?.phone || fieldValue(activeSlip?.content ?? "", ["Telefono", "Cellulare", "Recapito"]))
  const changePracticeContact = (field: "contactNameOverride" | "contactPhoneOverride", value: string) => {
    if (!activeSlip || !linkedWorkContact || isReadOnly) return
    void updateSlip(activeSlip.id, { [field]: value.slice(0, field === "contactNameOverride" ? 130 : 40) }, { persist: false })
    queueAutosave(activeSlip.id)
  }
  // Email is canonical on the contact (or on this slip if none linked). No practice-level override.
  const emailFrom = (slip: Slip | undefined) => {
    if (!slip) return ""
    if (typeof slip.contactEmail === "string") return slip.contactEmail
    return fieldValue(slip.content, ["Email", "E-mail"])
  }
  const emailOwner = linkedWorkContact ?? activeSlip
  const contactEmail = linkedWorkContact
    ? (typeof linkedWorkContact.contactEmail === "string" ? linkedWorkContact.contactEmail : emailFrom(linkedWorkContact) || emailFrom(activeSlip))
    : emailFrom(activeSlip)
  const changeEmail = (value: string) => {
    if (!emailOwner || isReadOnly) return
    const id = emailOwner.id
    if (emailTimer.current) {
      window.clearTimeout(emailTimer.current.timer)
      if (emailTimer.current.id !== id) void saveSlip(emailTimer.current.id)
    }
    void updateSlip(id, { contactEmail: value.slice(0, 254) }, { persist: false })
    emailTimer.current = { id, timer: window.setTimeout(() => { emailTimer.current = null; void saveSlip(id) }, 1000) }
  }
  const flushEmail = () => {
    if (!emailTimer.current) return
    const { id, timer } = emailTimer.current
    window.clearTimeout(timer)
    emailTimer.current = null
    void saveSlip(id)
  }
  const quoteLines = useMemo(() => readQuoteLines(activeSlip?.quoteLinesJson), [activeSlip?.quoteLinesJson])
  const isQuote = activeSlip?.shelfId === "preventivi"
  const isOrder = activeSlip?.shelfId === "ordini"
  const repairBrand = activeSlip?.repairBrand ?? fieldValue(activeSlip?.content ?? "", ["Marca"])
  const repairArticle = activeSlip?.repairArticle ?? fieldValue(activeSlip?.content ?? "", ["Articolo"])
  const repairFault = activeSlip?.repairFault ?? fieldValue(activeSlip?.content ?? "", ["Guasto"])
  const moveRepairFocus = (event: React.KeyboardEvent<HTMLInputElement>, field: "brand" | "fault") => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    event.stopPropagation()
    const next = event.currentTarget.closest("section")?.querySelector<HTMLElement>(`[data-repair-field="${field}"]`)
    next?.focus()
  }
  const changeRepair = (field: "repairBrand" | "repairArticle" | "repairFault", value: string) => {
    if (!activeSlip || !isRepair || isReadOnly) return
    void updateSlip(activeSlip.id, { [field]: value }, { persist: false })
    queueAutosave(activeSlip.id)
  }
  const quantityValue = activeSlip?.shelfId === "ordini"
    ? String(progress.requested ?? fieldValue(activeSlip.content, ["Quantità", "Q.tà"]))
    : structuredQuantities[activeSlip?.id ?? ""] || fieldValue(activeSlip?.content ?? "", ["Quantità", "Q.tà"])
  const candidates = useMemo(() => {
    if (!activeSlip) return []
    const linked = new Set(slipLinks[activeSlip.id] ?? [])
    const query = linkSearch.trim().toLocaleLowerCase("it")
    return slips.filter((slip) => slip.id !== activeSlip.id && !linked.has(slip.id) && (isRepair ? ["preventivi", "clienti"].includes(slip.shelfId) : ["preventivi", "ordini", "clienti", repairShelfId].includes(slip.shelfId) || isRepairShelf(slip.shelfId, legacyRepairShelfIds)) && (!query || `${slip.title} ${categoryFor(slip, shelves)}`.toLocaleLowerCase("it").includes(query)))
  }, [activeSlip, linkSearch, shelves, slips, slipLinks, isRepair, legacyRepairShelfIds])

  const openLinkDialog = () => {
    setLinkSearch("")
    setSelectedLinkIds([])
    setLinkSelectionError(null)
    setRelatedError(null)
    setLinkDialogOpen(true)
  }

  const toggleLinkCandidate = (slip: Slip, selected: boolean) => {
    setLinkSelectionError(null)
    if (selected) {
      setSelectedLinkIds((current) => current.filter((id) => id !== slip.id))
      return
    }
    const hasSelectedCustomer = canAttachContact && selectedLinkIds.some((id) => candidates.some((candidate) => candidate.id === id && candidate.shelfId === "clienti"))
    if (canAttachContact && slip.shelfId === "clienti" && hasSelectedCustomer) {
      setLinkSelectionError("Collega un solo contatto cliente alla volta.")
      return
    }
    setSelectedLinkIds((current) => [...current, slip.id])
  }

  useEffect(() => {
    const currentSlip = useStore.getState().slips.find((slip) => slip.id === activeSlipId)
    const currentDraft = activeSlipId ? useStore.getState().draftContactInfo[activeSlipId] : undefined
    if ((currentSlip?.shelfId === "note" || isRepairShelf(currentSlip?.shelfId, legacyRepairShelfIds)) && activeSlipId) ensureDraftContact(activeSlipId)
    setContactPanelOpen(Boolean(
      currentSlip && (currentSlip.shelfId === "preventivi" || currentSlip.shelfId === "ordini")
      || currentSlip?.shelfId === "note" || isRepairShelf(currentSlip?.shelfId, legacyRepairShelfIds)
      || currentSlip?.shelfId === "clienti" && (currentSlip.title === "Nuovo Contatto" || Boolean(typeof currentSlip.contactEmail === "string" ? currentSlip.contactEmail : fieldValue(currentSlip.content, ["Email", "E-mail"])))
      || currentSlip?.shelfId === "preventivi" && currentDraft && !currentDraft.contactId && !currentDraft.name && !currentDraft.phone
    ))
    setEmailOpen(Boolean(currentSlip && (typeof currentSlip.contactEmail === "string" ? currentSlip.contactEmail : fieldValue(currentSlip.content, ["Email", "E-mail"]))))
    flushEmail()
    setOrganizeOpen(false)
    setLinkDialogOpen(false)
    setSelectedLinkIds([])
    setLinkSearch("")
    setLinkSelectionError(null)
    setContactChoiceMode(null)
    setConversionDialogOpen(false)
    setUndoConfirmationOpen(false)
    setRelatedError(null)
  }, [activeSlipId, ensureDraftContact])

  useEffect(() => {
    const current = useStore.getState().slips.find((slip) => slip.id === activeSlipId)
    if (orderProgressDraftRef.current && orderProgressDraftRef.current.id !== activeSlipId) flushOrderProgressDraft(orderProgressDraftRef.current.id)
    if (current?.shelfId === "ordini") {
      const progressNow = useStore.getState().orderProgress[current.id] ?? { requested: null, received: 0 }
      let saved: { requested?: string; received?: string } | null = null
      try { saved = JSON.parse(window.localStorage.getItem(`fernot-order-progress-draft-${current.id}`) ?? "null") } catch { saved = null }
      const next = {
        id: current.id,
        requested: typeof saved?.requested === "string" ? saved.requested : String(progressNow.requested ?? fieldValue(current.content, ["Quantità", "Q.tà"]) ?? ""),
        received: typeof saved?.received === "string" ? saved.received : String(progressNow.received),
        dirty: typeof saved?.requested === "string" || typeof saved?.received === "string",
      }
      orderProgressDraftRef.current = next
      setOrderProgressDraft(next)
    } else {
      orderProgressDraftRef.current = null
      setOrderProgressDraft(null)
    }
    return () => {
      flushOrderProgressDraft(activeSlipId ?? undefined)
      if (metaAutosaveTimeoutRef.current) { clearTimeout(metaAutosaveTimeoutRef.current); metaAutosaveTimeoutRef.current = null }
      if (activeSlipId) void flushSlipMeta(activeSlipId)
      if (orderProgressTimerRef.current) { clearTimeout(orderProgressTimerRef.current); orderProgressTimerRef.current = null }
    }
  }, [activeSlipId, flushOrderProgressDraft, flushSlipMeta])

  const previousSlipIdRef = useRef<string | null>(activeSlipId)
  useEffect(() => {
    const previousId = previousSlipIdRef.current
    if (previousId && previousId !== activeSlipId) {
      if (autosaveTimeoutRef.current) { clearTimeout(autosaveTimeoutRef.current); autosaveTimeoutRef.current = null }
      void saveSlip(previousId)
    }
    previousSlipIdRef.current = activeSlipId
  }, [activeSlipId, saveSlip])

  const handleGuideEnter = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!activeSlipId || isReadOnly || event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    const guides = activeShelf?.id === "ordini"
      ? ["Ordine", "Codice/misura", "Quantità", "Fornitore", "Note"]
      : activeShelf?.id === "preventivi"
        ? ["Articoli", "Quantità", "Da ordinare", "Note"]
        : []
    if (!guides.length) return
    const textarea = event.currentTarget
    const text = textarea.value
    const caret = textarea.selectionStart
    if (caret !== textarea.selectionEnd) return
    const edit = getSlipListEdit(text, caret)
    if (edit) {
      event.preventDefault()
      void updateSlip(activeSlipId, { content: edit.content }, { persist: false })
      queueAutosave(activeSlipId)
      window.requestAnimationFrame(() => { if (document.activeElement === textarea && textarea.value === edit.content) textarea.setSelectionRange(edit.caret, edit.caret) })
      return
    }
    const lineStart = text.lastIndexOf("\n", caret - 1) + 1
    const lineBreak = text.indexOf("\n", caret)
    if (lineBreak < 0) return
    const line = text.slice(lineStart, lineBreak)
    const currentLabel = line.slice(0, line.indexOf(":")).trim()
    const currentIndex = guides.indexOf(currentLabel)
    if (currentIndex < 0 || currentIndex >= guides.length - 1) return
    const nextStart = lineBreak + 1
    const nextLineBreak = text.indexOf("\n", nextStart)
    const nextLine = text.slice(nextStart, nextLineBreak < 0 ? text.length : nextLineBreak)
    const nextMatch = nextLine.match(/^([ \t]*[^:]+:[ \t]*)/)
    if (!nextMatch || nextMatch[0].slice(0, nextMatch[0].indexOf(":")).trim() !== guides[currentIndex + 1]) return
    event.preventDefault()
    const nextCaret = nextStart + nextMatch[0].length
    window.requestAnimationFrame(() => textarea.setSelectionRange(nextCaret, nextCaret))
  }

  const createRelated = async (kind: "ordine" | "contatto", contactId?: string) => {
    if (!activeSlip || relatedBusy) return
    setRelatedBusy(true); setRelatedError(null)
    try {
      const fromQuote = activeSlip.shelfId === "preventivi"
      const item = fromQuote ? fieldValue(activeSlip.content, ["Articoli", "Articolo"]) : ""
      const quantity = fromQuote ? fieldValue(activeSlip.content, ["Quantità", "Q.tà"]) : ""
      const name = fromQuote ? fieldValue(activeSlip.content, ["Nome e cognome", "Nome"]) : ""
      const phone = fromQuote ? fieldValue(activeSlip.content, ["Telefono", "Cellulare", "Recapito"]) : ""
      const email = fromQuote ? contactEmail.trim() : ""
      const isOrder = kind === "ordine"
      const content = isOrder
        ? `Articolo: ${item}\nQuantità: ${quantity}\nFornitore:\nNote:`
        : `Nome e cognome: ${name}\nTelefono: ${phone}\nEmail: ${email}\nNote:`
      const id = await addSlip({
        shelfId: isOrder ? "ordini" : "clienti",
        type: isOrder ? "vuoto" : "contatto",
        title: isOrder ? `Ordine da: ${activeSlip.title}` : (name ? `Contatto: ${name}` : "Nuovo Contatto da preventivo"),
        content,
      })
      if (!useStore.getState().slips.some((slip) => slip.id === id)) throw new Error("created_slip_missing")
      if (!isOrder && email) await updateSlip(id, { contactEmail: email })
      await linkSlipsTogether([activeSlip.id, id, ...(isOrder && contactId ? [contactId] : [])])
      await labelSlipLink(activeSlip.id, id, isOrder ? "Ordine creato" : "Contatto creato", "Creato da preventivo")
      if (isOrder) {
        const requested = quantity.match(/\d+/)?.[0]
        setOrderProgress(id, { requested: requested ? Number(requested) : null, received: 0 })
      }
      useStore.getState().setActiveSidebarShelf(isOrder ? "ordini" : "clienti")
      useStore.getState().setActiveSlip(id)
      onOpenLinked(id, isOrder ? "ordini" : "clienti")
      setContactChoiceMode(null)
    } catch {
      setRelatedError("Non sono riuscito a creare il foglio. Riprova.")
    } finally { setRelatedBusy(false) }
  }

  const createOrder = () => {
    if (existingContacts.length > 1) { setContactChoiceMode("ordine"); return }
    void createRelated("ordine", existingContacts[0]?.id)
  }

  const connectSelectedSlips = async () => {
    if (!activeSlipId || !selectedLinkIds.length || relatedBusy) return
    setRelatedBusy(true)
    setRelatedError(null)
    setLinkSelectionError(null)
    try {
      const selected = useStore.getState().slips.filter((slip) => selectedLinkIds.includes(slip.id))
      const selectedContacts = selected.filter((slip) => slip.shelfId === "clienti")
      if (canAttachContact && selectedContacts.length > 1) throw new Error("multiple_customer_contacts")
      await linkSlipsTogether([activeSlipId, ...selectedLinkIds])
      if (useStore.getState().syncError) throw new Error("link_save_failed")
      if (canAttachContact && selectedContacts.length === 1) {
        const contact = selectedContacts[0]
        const contactDraft = useStore.getState().draftContactInfo[contact.id]
        prefillDraftContact(activeSlipId, {
          name: contactDraft?.name || fieldValue(contact.content, ["Nome", "Nome e cognome"]) || contact.title,
          phone: contactDraft?.phone || fieldValue(contact.content, ["Telefono", "Cellulare", "Recapito"]),
        })
        linkDraftContact(activeSlipId, contact.id)
        setContactPanelOpen(true)
        setContactSaveMessage("Contatto collegato")
      }
      setLinkDialogOpen(false)
      setSelectedLinkIds([])
      setLinkSearch("")
    } catch {
      setRelatedError("Non sono riuscito a salvare i collegamenti. Riprova.")
    } finally {
      setRelatedBusy(false)
    }
  }

  const moveQuoteToOrders = async () => {
    if (!activeSlipId || relatedBusy || conversionBusyRef.current || isReadOnly) return
    conversionBusyRef.current = true
    setRelatedBusy(true)
    setRelatedError(null)
    try {
      if (autosaveTimeoutRef.current) { clearTimeout(autosaveTimeoutRef.current); autosaveTimeoutRef.current = null }
      await saveSlip(activeSlipId)
      if (useStore.getState().syncError) {
        setRelatedError("Salva le ultime modifiche prima di trasformare questo preventivo.")
        return
      }
      const moved = await transformQuoteToOrder(activeSlipId)
      if (!moved) {
        setRelatedError("Spostamento non riuscito: il preventivo è rimasto invariato.")
        return
      }
      onOpenLinked(activeSlipId, "ordini")
    } finally {
      conversionBusyRef.current = false
      setRelatedBusy(false)
    }
  }

  const undoQuoteMove = async () => {
    if (!activeSlip || activeSlip.shelfId !== "ordini" || slipOrigins[activeSlip.id] !== "preventivo" || relatedBusy || isReadOnly) return
    setRelatedBusy(true)
    setRelatedError(null)
    try {
      if (autosaveTimeoutRef.current) { clearTimeout(autosaveTimeoutRef.current); autosaveTimeoutRef.current = null }
      await saveSlip(activeSlip.id)
      if (useStore.getState().syncError) {
        setRelatedError("Salva le ultime modifiche prima di riportare la scheda in Preventivi.")
        return
      }
      const result = await undoQuoteToOrder(activeSlip.id)
      if (result === "ok") {
        setRelatedError(null)
        onOpenLinked(activeSlip.id, "preventivi")
      } else if (result === "conflict") {
        setRelatedError("Ritorno non eseguito: la scheda è stata spostata o modificata in conflitto. Resta in Ordini.")
      } else if (result === "missing") {
        setRelatedError("Ritorno non eseguito: la scheda è nel cestino o non è disponibile.")
      } else {
        setRelatedError("Ritorno non riuscito: la scheda resta in Ordini. Riprova.")
      }
    } finally {
      setRelatedBusy(false)
    }
  }

  const saveDraftContact = async () => {
    if (!activeSlip || activeSlip.shelfId === "clienti" || contactBusyRef.current || isReadOnly) return
    const currentDraft = useStore.getState().draftContactInfo[activeSlip.id]
    if (!currentDraft || currentDraft.contactId) return
    const name = currentDraft.name.trim()
    const phone = normalizePhoneNumber(currentDraft.phone)
    if (!name || !phone) return
    if (!isValidPhoneNumber(phone)) { setContactSaveMessage("Controlla il numero di telefono (7–15 cifre). "); return }
    contactBusyRef.current = true
    setContactSaveMessage(null)
    try {
      const matches = useStore.getState().slips.filter((slip) => slip.id !== activeSlip.id && slip.shelfId === "clienti" && normalizePhoneNumber(useStore.getState().draftContactInfo[slip.id]?.phone || labeledPhoneFromSlip(slip) || "") === phone)
      let contactId: string
      if (matches.length > 1) {
        setContactSaveMessage("Più contatti hanno questo numero: collega quello corretto da Collegati.")
        return
      }
      if (matches.length === 1) contactId = matches[0].id
      else {
        contactId = await addSlip({ shelfId: "clienti", type: "contatto", title: name, content: `Nome: ${name}\nTelefono: ${currentDraft.phone.trim()}` }, { activate: false })
        setDraftContactField(contactId, "name", name)
        setDraftContactField(contactId, "phone", currentDraft.phone.trim())
        const source = useStore.getState().slips.find((slip) => slip.id === activeSlip.id)
        const email = emailFrom(source).trim()
        if (email) await updateSlip(contactId, { contactEmail: email })
        if (!useStore.getState().slips.some((slip) => slip.id === contactId)) throw new Error("contact_creation_failed")
      }
      await linkSlipsTogether([activeSlip.id, contactId])
      linkDraftContact(activeSlip.id, contactId)
      await labelSlipLink(activeSlip.id, contactId, matches.length ? "Contatto" : "Contatto creato", matches.length ? "Pratica collegata" : "Pratica collegata")
      setContactSaveMessage(matches.length ? "Contatto esistente collegato" : "Contatto creato e collegato")
    } catch {
      setContactSaveMessage("Non è stato possibile creare il contatto. Riprova.")
    } finally { contactBusyRef.current = false }
  }

  const draftNameForEffect = activeSlip ? draftContactInfo[activeSlip.id]?.name : undefined
  const draftPhoneForEffect = activeSlip ? draftContactInfo[activeSlip.id]?.phone : undefined
  useEffect(() => {
    if (!activeSlip || (!isRepair && activeSlip.shelfId !== "preventivi" && activeSlip.shelfId !== "ordini" && activeSlip.shelfId !== "note")) return
    const draft = draftContactInfo[activeSlip.id]
    if (!draft || draft.contactId || !draft.name.trim() || !draft.phone.trim()) return
    const timer = window.setTimeout(() => { void saveDraftContact() }, 1000)
    return () => window.clearTimeout(timer)
  }, [activeSlip?.id, activeSlip?.shelfId, draftNameForEffect, draftPhoneForEffect, isRepair])

  const saveContactSheet = async () => {
    if (!activeSlip || !isContact || isReadOnly) return
    const draft = useStore.getState().draftContactInfo[activeSlip.id]
    const name = draft?.name.trim() || fieldValue(activeSlip.content, ["Nome", "Nome e cognome"])
    const phoneRaw = draft?.phone.trim() || fieldValue(activeSlip.content, ["Telefono", "Cellulare", "Recapito"])
    const phone = normalizePhoneNumber(phoneRaw)
    if (phone && !isValidPhoneNumber(phone)) { setContactSaveMessage("Controlla il numero di telefono (7–15 cifre)."); return }
    if (phone) {
      const duplicate = useStore.getState().slips.find((slip) => slip.id !== activeSlip.id && slip.shelfId === "clienti" && normalizePhoneNumber(useStore.getState().draftContactInfo[slip.id]?.phone || labeledPhoneFromSlip(slip) || "") === phone)
      if (duplicate) { setContactSaveMessage(`Numero già presente in «${duplicate.title}»: controlla prima di salvare.`); return }
    }
    if (draft) {
      if (name) setDraftContactField(activeSlip.id, "name", name)
      if (phoneRaw) setDraftContactField(activeSlip.id, "phone", phoneRaw)
    }
    if (name && activeSlip.title === "Nuovo Contatto") await updateSlip(activeSlip.id, { title: name }, { persist: false })
    await saveSlip(activeSlip.id)
    setContactSaveMessage(useStore.getState().syncError ? "Contatto non ancora sincronizzato." : "Contatto salvato")
  }

  if (!activeSlip) {
    return (
      <div className="flex h-full items-center justify-center bg-gradient-to-br from-card via-card to-secondary/30">
        <div className="text-center p-8">
          <div className="mx-auto mb-6 h-24 w-24 rounded-3xl bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center shadow-lg">
            <span className="text-5xl">📝</span>
          </div>
          <h3 className="fernot-empty-invitation text-xl font-bold mb-2">{emptyShelf?.id === "ordini" ? "Scegli un ordine dall’elenco" : emptyShelf?.id === "preventivi" ? "Scegli un preventivo dall’elenco" : emptyShelf?.id === "clienti" ? "Scegli un contatto dall’elenco" : emptyShelf?.id === "note" ? "Scegli una nota dall’elenco" : "Scegli un foglio dall’elenco"}</h3>
        </div>
      </div>
    )
  }

  const trashAction = (<AlertDialog><AlertDialogTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label="Sposta nel cestino" title="Sposta nel cestino" className="ml-auto size-11 shrink-0 rounded-xl text-destructive"><Trash2 aria-hidden="true" className="h-4 w-4"/></Button></AlertDialogTrigger><AlertDialogContent className="max-w-[calc(100%-2rem)] rounded-2xl sm:max-w-md"><AlertDialogHeader><AlertDialogTitle>Mettere il foglio nel cestino?</AlertDialogTitle><AlertDialogDescription>Puoi ripristinarlo dal Cestino insieme ai collegamenti e alle scadenze.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel className="min-h-11 rounded-xl">Annulla</AlertDialogCancel><AlertDialogAction onClick={handleDelete} className="min-h-11 rounded-xl bg-destructive text-destructive-foreground">Sposta nel cestino</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>)
  const printFields: SlipPrintFields = {
    heading: slipPrintHeading(activeSlip.shelfId),
    title: activeSlip.title.trim() || titleDefault || "Foglio",
    note: activeSlip.content,
    contactName, phone: contactPhone, lines: filledQuoteLines(quoteLines),
    email: contactEmail.trim() || undefined,
    ...(isRepair ? { repair: { date: printQuoteDate(activeSlip.createdAt), brand: repairBrand, article: repairArticle, fault: repairFault } } : {}),
    ...(isQuote ? { quote: { date: printQuoteDate(activeSlip.createdAt), lines: filledQuoteLines(quoteLines) } } : {}),
  }
  return (
    <div
      className="flex h-full flex-col bg-card"
    >
      {/* Editor header */}
      <div className="flex min-h-14 shrink-0 items-center justify-between gap-2.5 border-b border-border bg-card px-3 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="max-w-[45vw] truncate rounded-full bg-secondary px-3 py-1.5 text-xs font-semibold text-secondary-foreground">{activeShelf?.name || "Generale"}</span>
          <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold", saveStatusClass)} aria-live="polite">
            <span className={cn("h-2 w-2 rounded-full", saveStatusDotClass)} />{saveStatusText}
          </span>
        </div>
        <Button variant="ghost" size="icon" onClick={handleCloseSlip} className="h-11 w-11 shrink-0 rounded-xl" title="Chiudi foglio" aria-label="Chiudi foglio"><X className="h-4 w-4" /></Button>
      </div>

      {/* Scheda: comandi compatti sopra la nota quadrettata */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-8 sm:py-6">
        <div className="mx-auto max-w-2xl">
          {review && !repairDateReview && (review.meta.length > 0 || review.progress.length > 0) && <section aria-label="Confronta le versioni" className="mb-3 space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
            <p className="font-semibold">Questa scheda ha valori diversi online e su questo dispositivo.</p>
            {[...review.meta, ...review.progress].map(({ key, local, remote }) => <p key={key}><strong>{reviewFieldNames[key]}:</strong> online {formatReviewValue(remote)} · qui {formatReviewValue(local)}</p>)}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" disabled={isReadOnly || isSaving} onClick={() => void applyReview("remote")}>Tieni i dati online</Button>
              <Button type="button" size="sm" variant="outline" disabled={isReadOnly || isSaving} onClick={() => void applyReview("local")}>Salva le modifiche di qui</Button>
            </div>
            {reviewMessage?.id === activeSlipId && <p role="status">{reviewMessage.text}</p>}
          </section>}
          <div className="grid min-w-0 gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <input ref={titleRef} aria-label="Titolo del foglio" type="text" value={focusTitleId === activeSlip.id && titleDefault === activeSlip.title ? "" : activeSlip.title} onChange={handleTitleChange} onBlur={() => { handleTitleBlur(); handleNoteBlur() }} readOnly={isReadOnly} placeholder={isRepair ? repairTitle : activeSlip.shelfId === "preventivi" && activeSlip.type === "preventivo" ? "Nuovo preventivo…" : activeSlip.shelfId === "ordini" ? "Nuovo ordine…" : activeSlip.shelfId === "clienti" ? "Nuovo contatto…" : activeSlip.shelfId === "note" ? "Nuova nota…" : "Nome del foglio"} className={cn("min-w-0 flex-1 border-0 bg-transparent px-0 py-2 text-2xl font-bold leading-tight text-foreground placeholder:text-muted-foreground/55 focus:outline-none focus:ring-0 sm:text-3xl", isReadOnly && "cursor-default")} />
              <SlipPrintButton key={activeSlip.id} {...printFields} />
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {linkColors.has(activeSlip.id) && <SlipIcon shelfId={activeSlip.shelfId} shelfIcon={activeShelf?.icon} linkColor={linkColors.get(activeSlip.id)} className="size-8 bg-muted/60 text-base" />}
              <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">{categoryLabel}</span>
              {activeSlip.shelfId === "ordini" && slipOrigins[activeSlip.id] === "preventivo" && <button type="button" data-testid="converted-order-marker" disabled={relatedBusy || isReadOnly} onClick={() => setUndoConfirmationOpen(true)} aria-label="✓ In ordine: tocca per riportare in Preventivi" title="Tocca per riportare lo stesso foglio in Preventivi" className="inline-flex h-10 shrink-0 items-center rounded-full border border-emerald-300 bg-emerald-50 px-2 text-xs font-bold text-emerald-900 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">✓ In ordine</button>}
            </div>
            {(isRepair || ["preventivi", "ordini", "note"].includes(activeSlip.shelfId)) ? <div data-testid="slip-compact-controls" className="flex min-w-0 flex-nowrap items-center gap-1.5">
              {(isRepair || ["preventivi", "ordini", "note"].includes(activeSlip.shelfId)) && <Button type="button" variant="outline" aria-pressed={activeSlip.isUrgent} aria-label={activeSlip.isUrgent ? "🔥 Urgente, attivo. Disattiva" : "🔥 Urgente, disattivato. Attiva"} title={activeSlip.isUrgent ? "Disattiva urgenza" : "Segna urgente senza impostare una scadenza"} disabled={isReadOnly} onClick={() => { void updateSlip(activeSlip.id, { isUrgent: !activeSlip.isUrgent }) }} className={cn("h-11 shrink-0 justify-start gap-1 rounded-xl border-input px-2 text-xs font-semibold", activeSlip.isUrgent ? "!border-red-300 bg-red-50 text-red-800 hover:bg-red-100 dark:!border-red-900 dark:bg-red-950 dark:text-red-200 dark:hover:bg-red-900" : "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary")}><Flame aria-hidden="true" className={cn("size-3.5", activeSlip.isUrgent && "fill-red-500 text-red-600 dark:fill-red-400 dark:text-red-300")}/><span>Urgente</span></Button>}
              {(activeShelf?.id === "preventivi" || activeShelf?.id === "ordini") && <label className="min-w-0 max-w-[11rem] flex-1 text-xs font-semibold text-muted-foreground"><span className="sr-only">Stato</span><span className="relative block min-w-0"><select id="slip-work-status" disabled={isReadOnly} value={slipStatuses[activeSlip.id] ?? (activeShelf.id === "preventivi" ? "bozza" : "da_ordinare")} onChange={(event) => { void setSlipStatus(activeSlip.id, event.target.value as "bozza" | "inviato" | "accettato" | "rifiutato" | "da_ordinare" | "ordinato" | "completato"); queueMetaAutosave(activeSlip.id) }} className="h-11 w-full min-w-0 appearance-none truncate rounded-xl border border-input bg-secondary/40 py-0 pl-2 pr-6 text-xs font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50">{activeShelf.id === "preventivi" ? <><option value="bozza">Bozza</option><option value="inviato">Inviato</option><option value="accettato">Accettato</option><option value="rifiutato">Non accettato</option></> : <><option value="da_ordinare">Da ordinare</option><option value="ordinato">Ordinato</option><option value="completato">Completato</option></>}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-1.5 top-1/2 size-3.5 -translate-y-1/2" /></span></label>}
              {isRepair && <select aria-label="Stato riparazione" value={slipStatuses[activeSlip.id] === "completato" ? "completato" : "in_corso"}
                disabled={isReadOnly} className="h-11 min-w-0 flex-1 truncate rounded-xl border border-input bg-secondary/40 px-2 text-sm sm:max-w-44"
                onChange={(event) => {
                  const value = event.target.value === "completato" ? "completato" : "in_corso"
                  void setSlipStatus(activeSlip.id, value)
                  queueMetaAutosave(activeSlip.id)
                }}>
                <option value="in_corso">In corso</option>
                <option value="completato">Completata</option>
              </select>}
              {calendarControl}
            </div> : activeSlip.shelfId !== "clienti" ? calendarControl : null}
          </div>
          <div className={cn("fernot-slip-history mt-2", hasConversionDate || (activeSlip.shelfId === "ordini" && authorNames.transformer) ? "fernot-slip-history-converted" : "fernot-slip-history-created-only")} aria-label="Date e attribuzione">
            <div className="fernot-slip-history-cell">
              <time className="fernot-slip-history-date" dateTime={activeSlip.createdAt.toISOString()}>{formatHistoryDate(activeSlip.createdAt)}</time>
              <div className="fernot-slip-history-label"><span>Creato</span>{authorNames.creator && <span>da <strong>{authorNames.creator}</strong></span>}</div>
            </div>
            {(hasConversionDate || (activeSlip.shelfId === "ordini" && authorNames.transformer)) && <div className="fernot-slip-history-cell">
              <time className="fernot-slip-history-date" dateTime={hasConversionDate ? conversionDate!.toISOString() : undefined}>{hasConversionDate ? formatHistoryDate(conversionDate!) : "Data non disponibile"}</time>
              <div className="fernot-slip-history-label"><span>Trasformato</span>{authorNames.transformer && <span>da <strong>{authorNames.transformer}</strong></span>}</div>
            </div>}
          </div>
          {canUseContactPanel && <section className="mt-3 min-w-0 overflow-hidden rounded-xl border border-border bg-background/70">
            <div className="flex min-w-0 items-center">
            <button type="button" aria-expanded={contactPanelOpen} aria-controls={`contact-fields-${activeSlip.id}`} onClick={() => setContactPanelOpen((open) => !open)} className="flex min-h-11 w-full min-w-0 items-center gap-2 px-3 text-left text-sm font-semibold text-foreground">
              <UserRound className="h-4 w-4 shrink-0 text-primary"/><span className="shrink-0">Contatto</span>
              {contactSummaryName && <span className="min-w-0 truncate text-xs font-medium text-muted-foreground">· {contactSummaryName}</span>}
              {contactPanelOpen ? <ChevronUp className="ml-auto h-4 w-4 shrink-0"/> : <ChevronDown className="ml-auto h-4 w-4 shrink-0"/>}
            </button>
            <button type="button"
              aria-expanded={contactPanelOpen && emailOpen}
              aria-controls={contactPanelOpen && emailOpen ? `contact-email-${activeSlip.id}` : undefined}
              onClick={() => { setEmailOpen(!contactPanelOpen || !emailOpen); setContactPanelOpen(true) }}
              className="mr-2 min-h-10 shrink-0 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-secondary">
              Email
            </button>
            </div>
            {contactPanelOpen && <div id={`contact-fields-${activeSlip.id}`} className="grid gap-2 border-t border-border p-3 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1 text-xs font-semibold text-muted-foreground">Nome<input aria-label={isContact || isNoteSlip ? "Nome contatto" : "Nome cliente"} value={contactName} disabled={isReadOnly || (canAttachContact && existingContacts.length > 1 && !linkedWorkContact)} onChange={(event) => { if (linkedWorkContact) { changePracticeContact("contactNameOverride", event.target.value); return } if (draftContact) { setDraftContactField(activeSlip.id, "name", event.target.value); if (isContact) { void updateSlip(activeSlip.id, { content: replaceField(activeSlip.content, ["Nome", "Nome e cognome"], "Nome", event.target.value) }, { persist: false }); queueAutosave(activeSlip.id) } } else { void updateSlip(activeSlip.id, { content: replaceField(activeSlip.content, isContact || isNoteSlip ? ["Nome", "Nome e cognome"] : ["Nome", "Nome e cognome", "Cliente"], "Nome", event.target.value) }, { persist: false }); queueAutosave(activeSlip.id) } }} onBlur={() => { if (linkedWorkContact) flushAutosave(activeSlip.id); else if (draftContact && !isContact) void saveDraftContact(); else flushAutosave(activeSlip.id) }} placeholder={isContact || isNoteSlip ? "Nome e cognome" : "Nome cliente"} className="h-10 min-w-0 rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground disabled:opacity-80"/></label>
              <label className="grid min-w-0 gap-1 text-xs font-semibold text-muted-foreground">Telefono<input aria-label={isContact || isNoteSlip ? "Telefono contatto" : "Telefono cliente"} type="tel" inputMode="tel" value={contactPhone} disabled={isReadOnly || (canAttachContact && existingContacts.length > 1 && !linkedWorkContact)} onChange={(event) => { if (linkedWorkContact) { changePracticeContact("contactPhoneOverride", event.target.value); return } if (draftContact) { setDraftContactField(activeSlip.id, "phone", event.target.value); if (isContact) { void updateSlip(activeSlip.id, { content: replaceField(activeSlip.content, ["Telefono", "Cellulare", "Recapito"], "Telefono", event.target.value) }, { persist: false }); queueAutosave(activeSlip.id) } } else { void updateSlip(activeSlip.id, { content: replaceField(activeSlip.content, ["Telefono", "Cellulare", "Recapito"], "Telefono", event.target.value) }, { persist: false }); queueAutosave(activeSlip.id) } }} onBlur={() => { if (linkedWorkContact) flushAutosave(activeSlip.id); else if (draftContact && !isContact) void saveDraftContact(); else flushAutosave(activeSlip.id) }} placeholder="Numero di telefono" className="h-10 min-w-0 rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground disabled:opacity-80"/></label>
              {emailOpen && <label id={`contact-email-${activeSlip.id}`} className="grid min-w-0 gap-1 text-xs font-semibold text-muted-foreground sm:col-span-2">
                Email{linkedWorkContact ? " del contatto collegato" : ""}
                <input aria-label="Indirizzo email" type="email" inputMode="email" autoComplete="email" maxLength={254}
                  value={contactEmail}
                  disabled={isReadOnly || (canAttachContact && existingContacts.length > 1 && !linkedWorkContact)}
                  onChange={(event) => changeEmail(event.target.value)}
                  onBlur={flushEmail}
                  placeholder="nome@esempio.it"
                  className="h-10 min-w-0 rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground disabled:opacity-80" />
              </label>}
              {isContact && draftContact && <Button type="button" onClick={() => void saveContactSheet()} disabled={isReadOnly} className="min-h-11 sm:col-span-2">Salva contatto</Button>}
              {isContact && contactSaveMessage && <p role="status" className="text-xs text-muted-foreground sm:col-span-2">{contactSaveMessage}</p>}
              {canAttachContact && draftContact && <p className="text-[11px] text-muted-foreground sm:col-span-2">{draftContact.contactId ? "Contatto collegato. Le correzioni qui valgono solo per questa scheda." : "Facoltativo: il contatto viene collegato quando nome e telefono sono completi."} {contactSaveMessage}</p>}
            </div>}
          </section>}
          <div className="fernot-action-row mt-2">
          {(canAttachContact || isContact) && <div className="contents">
            <Button type="button" variant="ghost" className={cn("fernot-action-labeled", groupPalette && "fernot-collega-color")} style={groupPalette ? { "--fernot-link-light": groupPalette[1], "--fernot-link-dark": groupPalette[2] } as CSSProperties : undefined} data-link-color={groupColor?.paletteIndex} title={groupPalette ? `Collegato · Gruppo ${groupPalette[0]}` : "Collega fogli esistenti"} onClick={openLinkDialog}><Link2 aria-hidden="true" className="h-4 w-4 shrink-0"/><span>{linkedSlips.length ? "Collegato" : "Collega"}</span></Button>
          </div>}
          {activeShelf?.id === "preventivi" && <div className="contents"><Button type="button" disabled={relatedBusy || isReadOnly} onClick={() => setConversionDialogOpen(true)} aria-label="Trasforma in ordine" title="Trasforma in ordine" className="fernot-action-transform"><ShoppingBasket className="h-4 w-4 shrink-0"/><span>Trasforma in ordine</span></Button>{isReadOnly && <span className="sr-only">Sblocca modifica per trasformare.</span>}</div>}
          {isOrder && <div className="contents">
            <Button type="button" variant="ghost" onClick={() => setOrganizeOpen((value) => !value)} aria-expanded={organizeOpen} aria-label={organizeOpen ? "Chiudi Organizza" : "Apri Organizza"} title="Organizza" className="fernot-action-organize"><span>{organizeOpen ? "Organizza ✓" : "Organizza"}</span></Button>
          </div>}
          {trashAction}
          </div>
          {relatedError && <p role="alert" className="mt-2 text-sm text-destructive">{relatedError}</p>}
          {isOrder && organizeOpen && <section aria-label="Organizza" className="mt-1 grid gap-3 rounded-xl border border-border bg-secondary/20 p-3 sm:grid-cols-2">
            {activeShelf?.id === "ordini" && <div className="grid w-full grid-cols-3 gap-2 rounded-xl border border-border bg-background/60 p-2 sm:col-span-2">
              <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">Richiesta<Input aria-label="Quantità richiesta" type="number" min="0" className="h-10 w-full min-w-0 rounded-xl text-foreground" disabled={isReadOnly} value={orderProgressDraft?.id === activeSlip.id ? orderProgressDraft.requested : progress.requested ?? quantityValue} onChange={(event) => changeOrderProgressDraft("requested", event.target.value)} onBlur={() => flushOrderProgressDraft(activeSlip.id)}/></label>
              <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">Ricevuti<Input aria-label="Quantità ricevuta" type="number" min="0" className="h-10 w-full min-w-0 rounded-xl text-foreground" disabled={isReadOnly} value={orderProgressDraft?.id === activeSlip.id ? orderProgressDraft.received : progress.received} onChange={(event) => changeOrderProgressDraft("received", event.target.value)} onBlur={() => flushOrderProgressDraft(activeSlip.id)}/></label>
              <div className="flex min-h-10 min-w-0 items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2"><span className="text-xs font-medium text-muted-foreground">Mancanti</span><strong className="text-sm text-foreground">{progress.requested === null ? "—" : Math.max(0, progress.requested - progress.received)}</strong></div>
              <p className="col-span-3 px-1 text-xs font-semibold text-muted-foreground">{receiptStatus}</p>
            </div>}
          </section>}
          {isRepair && <section aria-label="Dati della riparazione" className="fernot-paper-note mt-3 min-w-0 space-y-1 rounded-xl border border-border/80 px-3 py-3">
            <label className="grid min-w-0 grid-cols-[7ch_minmax(0,1fr)] items-center gap-2 text-base font-semibold">
              <span>Articolo:</span>
              <Input data-repair-field="article" value={repairArticle} readOnly={isReadOnly} maxLength={repairLimits.article} onChange={(event) => changeRepair("repairArticle", event.target.value)}
                onKeyDown={(event) => moveRepairFocus(event, "brand")} onBlur={() => flushAutosave(activeSlip.id)}
                className="h-10 min-w-0 rounded-none border-0 bg-transparent px-1 text-base font-normal shadow-none dark:bg-transparent" placeholder="Articolo o modello" />
            </label>
            <label className="grid min-w-0 grid-cols-[7ch_minmax(0,1fr)] items-center gap-2 text-base font-semibold">
              <span>Marca:</span>
              <Input data-repair-field="brand" value={repairBrand} readOnly={isReadOnly} maxLength={repairLimits.brand} onChange={(event) => changeRepair("repairBrand", event.target.value)}
                onKeyDown={(event) => moveRepairFocus(event, "fault")} onBlur={() => flushAutosave(activeSlip.id)}
                className="h-10 min-w-0 rounded-none border-0 bg-transparent px-1 text-base font-normal shadow-none dark:bg-transparent" placeholder="Marca del prodotto" />
            </label>
            <label className="grid min-w-0 grid-cols-[7ch_minmax(0,1fr)] items-start gap-2 text-base font-semibold">
              <span className="pt-2">Guasto:</span>
              <textarea data-repair-field="fault" value={repairFault} readOnly={isReadOnly} maxLength={repairLimits.fault} onChange={(event) => changeRepair("repairFault", event.target.value)}
                onBlur={() => flushAutosave(activeSlip.id)} className="min-h-20 w-full min-w-0 resize-y rounded-none border-0 bg-transparent px-1 py-2 text-base font-normal text-foreground"
                placeholder="Descrivi il guasto" />
            </label>
          </section>}
          {(isQuote || activeSlip.shelfId === "ordini" && quoteLines.length > 0) && <QuoteLines lines={quoteLines} readOnly={isReadOnly} onChange={(lines) => { void updateSlip(activeSlip.id, { quoteLinesJson: JSON.stringify(lines) }, { persist: false }); queueAutosave(activeSlip.id) }} onBlur={() => flushAutosave(activeSlip.id)} />}
          {noteHintMessage && <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">{noteHintMessage}</div>}
          {(suggestedDueDate || suggestedQuantity !== null) && <div className="mt-2 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">{suggestedDueDate && <div className="flex items-center justify-between gap-2"><span>Data prevista: {suggestedDueDate}</span><Button type="button" variant="outline" size="sm" onClick={() => { if (activeSlipId) { void setSlipDueDate(activeSlipId, suggestedDueDate); flushMetaAutosave(activeSlipId) } setSuggestedDueDate(null) }}>Usa data</Button></div>}{suggestedQuantity !== null && <div className="flex items-center justify-between gap-2"><span>Quantità suggerita: {suggestedQuantity}</span><Button type="button" variant="outline" size="sm" onClick={() => { if (activeSlipId) activeShelf?.id === "preventivi" ? setStructuredQuantity(activeSlipId, String(suggestedQuantity)) : setOrderProgress(activeSlipId, { requested: suggestedQuantity }); setSuggestedQuantity(null) }}>Usa quantità</Button></div>}</div>}
          {isQuote && <label htmlFor="slip-note" className="mt-4 block text-sm font-semibold">Note aggiuntive</label>}
          {(!isRepair || activeSlip.content.trim()) && <textarea id="slip-note" ref={contentRef} aria-label="Nota del foglio" value={activeSlip.content} onChange={handleContentChange} onKeyDown={handleGuideEnter} onBlur={(event) => { if (activeShelf?.id === "preventivi") void setStructuredQuantity(activeSlip.id, fieldValue(event.currentTarget.value, ["Quantità", "Q.tà"])); handleNoteBlur() }} readOnly={isReadOnly} placeholder={activeShelf?.id === "clienti" ? "Recapiti e note sul contatto…" : isQuote ? "Informazioni aggiuntive sul preventivo…" : "Dettagli, articoli, quantità e note…"} className={cn("fernot-paper-note mt-3 min-h-[18rem] w-full resize-y rounded-xl border border-border/80 px-4 py-3 text-[17px] leading-7 text-foreground placeholder:text-muted-foreground/65 focus:outline-none focus:ring-2 focus:ring-ring sm:min-h-[22rem]", isReadOnly && "cursor-default")}/>}
        </div>
      </div>

      {/* Status bar */}
      <div className="border-t border-border px-4 py-2 bg-gradient-to-r from-secondary/20 to-transparent sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
          <span>{activeSlip.content.length} caratteri</span>
          <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold", saveStatusClass)}>
            <span className={cn("h-1.5 w-1.5 rounded-full", saveStatusDotClass)} />
            <span>{hasSyncProblem || hasPendingSave || isSaving ? saveStatusText : `Salvato${lastSavedAt ? ` · ${formatDate(lastSavedAt)}` : ""}`}</span>
          </span>
        </div>
      </div>

      {typeof document !== "undefined" && createPortal(
        <article className="fernot-print-sheet" aria-hidden="true">
          {printFields.quote ? <>
            <header className="fernot-quote-brand"><img src={slipPrintLogo} alt="Rattazzi" width="118" height="74" /><div>{companyPrintLines.map((line, i) => i === 0 ? <strong key={line}>{line}</strong> : <div key={line}>{line}</div>)}</div></header>
            <svg className="fernot-quote-band" viewBox={`0 0 ${quoteBandWidth} ${quoteBandHeight}`} preserveAspectRatio="none" aria-hidden="true">
              {quoteBand.map(({ color, points }, index) => <polygon key={index} fill={color} points={points.map((point) => point.join(",")).join(" ")} />)}
            </svg>
            <div className="fernot-quote-heading"><strong>PREVENTIVO</strong><span>Data: {printFields.quote.date}</span></div>
            <p className="fernot-quote-subtitle">{printFields.title}</p>
            <div className="fernot-quote-contact"><div><span><b>Nome:</b> {contactName}</span><span><b>Telefono:</b> {contactPhone}</span></div>{printFields.email && <p><b>Email:</b> {printFields.email}</p>}</div>
            {printFields.quote.lines.length > 0 && <table className="fernot-quote-table"><thead><tr>{quoteHeaders.map((name) => <th key={name}>{name}</th>)}</tr></thead><tbody>{printFields.quote.lines.map((line) => <tr key={line.id}>{quoteLinePrintCells(line).map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table>}
            <div className="fernot-print-note"><b>Note:</b>{printFields.note.trim() ? "\n" + printFields.note : ""}</div>
            <footer className="fernot-quote-footer"><span>Firma / Timbro: __________________</span><span>Grazie per averci scelto.</span></footer>
          </> : <>
          <header className="fernot-print-brand"><img src={slipPrintLogo} alt="Rattazzi" width="118" height="74" /></header>
          <div className="fernot-print-contacts">
            <div><strong>Nome</strong><span>{contactName || "—"}</span></div>
            <div><strong>Telefono</strong><span>{contactPhone || "—"}</span></div>
            {printFields.email && <div><strong>Email</strong><span>{printFields.email}</span></div>}
          </div>
          <h1><span>{slipPrintHeading(activeSlip.shelfId)}</span>{activeSlip.title.trim() || titleDefault || "Foglio"}</h1>
          {printFields.lines?.length ? <table className="fernot-quote-table"><thead><tr>{quoteHeaders.map((name) => <th key={name}>{name}</th>)}</tr></thead><tbody>{printFields.lines.map((line) => <tr key={line.id}>{quoteLinePrintCells(line).map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table> : null}
          <div className="fernot-print-note">{activeSlip.content}</div>
          </>}
        </article>,
        document.body
      )}

      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-2xl" hiddenTitle="Collega fogli">
          <DialogHeader><DialogTitle>Collega fogli</DialogTitle><DialogDescription>Apri o scollega le schede già collegate, oppure aggiungine altre.</DialogDescription></DialogHeader>
          <section aria-label="Già collegati" className="space-y-2 border-b border-border pb-3">
            <h3 className="text-sm font-semibold">Già collegati{linkedSlips.length ? ` (${linkedSlips.length})` : ""}</h3>
            {linkedSlips.length === 0 && <p className="text-sm text-muted-foreground">Nessun foglio collegato.</p>}
            {linkedSlips.map((slip) => <div key={slip.id} className="flex min-w-0 items-center gap-2 rounded-xl border border-border p-2">
              {linkColors.has(slip.id) && <SlipIcon shelfId={slip.shelfId} shelfIcon={shelves.find((shelf) => shelf.id === slip.shelfId)?.icon} linkColor={linkColors.get(slip.id)} className="size-8 bg-muted/60 text-base" />}
              <button type="button" onClick={() => { setLinkDialogOpen(false); onOpenLinked(slip.id, slip.shelfId) }} className="min-w-0 flex-1 text-left">
                <span className="block text-xs font-semibold text-primary">{slipLinkCaptions[activeSlip.id]?.[slip.id] || categoryFor(slip, shelves)}</span><span className="block truncate text-sm font-medium">{slip.title}</span>
              </button>
              <Button type="button" variant="ghost" size="icon" aria-label={`Scollega ${slip.title}`} disabled={isReadOnly || relatedBusy} onClick={() => { if (activeSlipId) void unlinkSlips(activeSlipId, slip.id) }}><Unlink className="h-4 w-4"/></Button>
            </div>)}
          </section>
          <h3 className="text-sm font-semibold">Aggiungi fogli</h3>
          <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Cerca fogli da collegare" value={linkSearch} onChange={(event) => setLinkSearch(event.target.value)} placeholder="Cerca per titolo o categoria" className="min-h-11 rounded-xl pl-9" /></div>
          <div className="max-h-[42dvh] space-y-2 overflow-y-auto">
            {candidates.map((slip) => {
              const selected = selectedLinkIds.includes(slip.id)
              return <button type="button" key={slip.id} aria-pressed={selected} disabled={isReadOnly || relatedBusy} onClick={() => toggleLinkCandidate(slip, selected)} className={cn("flex min-h-14 w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors", selected ? "border-primary bg-primary/5" : "border-border hover:bg-secondary")}>
                <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md border", selected ? "border-primary bg-primary text-primary-foreground" : "border-input")}>{selected ? <Check className="h-4 w-4" /> : null}</span>
                <span className="min-w-0"><span className="block text-[11px] font-semibold text-primary">{categoryFor(slip, shelves)}</span><span className="block truncate text-sm font-medium">{slip.title}</span></span>
              </button>
            })}
            {!candidates.length && <p className="rounded-xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">Nessun foglio corrispondente.</p>}
            {linkSelectionError && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">{linkSelectionError}</p>}
          </div>
          {relatedError && <p role="alert" className="text-sm text-destructive">{relatedError}</p>}
          <DialogFooter><Button variant="outline" className="min-h-11 rounded-xl" disabled={relatedBusy} onClick={() => setLinkDialogOpen(false)}>Chiudi</Button><Button disabled={!selectedLinkIds.length || relatedBusy || isReadOnly} className="min-h-11 rounded-xl" onClick={() => void connectSelectedSlips()}>{relatedBusy ? "Collegamento…" : `Collega${selectedLinkIds.length > 1 ? ` (${selectedLinkIds.length})` : ""}`}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(contactChoiceMode)} onOpenChange={(open) => { if (!open) setContactChoiceMode(null) }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-2xl" hiddenTitle="Scegli il contatto">
          <DialogHeader><DialogTitle>{contactChoiceMode === "ordine" ? "A quale contatto collegare l'ordine?" : "Usa un contatto collegato"}</DialogTitle><DialogDescription>{contactChoiceMode === "ordine" ? "Scegli un contatto esistente o crea l'ordine senza collegarlo a un contatto." : "Per evitare duplicati, puoi aprire un contatto già collegato oppure creare un altro contatto esplicitamente."}</DialogDescription></DialogHeader>
          <div className="space-y-2">{existingContacts.map((contact) => <Button key={contact.id} type="button" variant="outline" disabled={relatedBusy} onClick={() => contactChoiceMode === "ordine" ? void createRelated("ordine", contact.id) : (setContactChoiceMode(null), onOpenLinked(contact.id, contact.shelfId))} className="min-h-14 w-full justify-start rounded-xl text-left"><span><span className="block text-[11px] font-semibold text-primary">Contatto</span><span className="block truncate">{contact.title}</span></span></Button>)}</div>
          <DialogFooter className="sm:justify-between"><Button type="button" variant="ghost" className="min-h-11 rounded-xl" onClick={() => setContactChoiceMode(null)}>Annulla</Button>{contactChoiceMode === "ordine" ? <Button type="button" className="min-h-11 rounded-xl" disabled={relatedBusy} onClick={() => void createRelated("ordine")}>Crea senza contatto</Button> : <Button type="button" variant="secondary" className="min-h-11 rounded-xl" disabled={relatedBusy} onClick={() => { setContactChoiceMode(null); void createRelated("contatto") }}>Crea un nuovo contatto</Button>}</DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={conversionDialogOpen} onOpenChange={(open) => { if (!relatedBusy) setConversionDialogOpen(open) }}>
        <DialogContent className="rounded-2xl" hiddenTitle="Conferma trasformazione">
          <DialogHeader><DialogTitle>Vuoi trasformare questo preventivo in un ordine?</DialogTitle><DialogDescription>La stessa scheda verrà spostata in Ordini articoli. Il contatto e gli altri collegamenti saranno mantenuti.</DialogDescription></DialogHeader>
          {relatedError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{relatedError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11 rounded-xl" disabled={relatedBusy} onClick={() => setConversionDialogOpen(false)}>No</Button>
            <Button type="button" className="min-h-11 rounded-xl" disabled={relatedBusy || isReadOnly} onClick={() => { if (conversionBusyRef.current) return; setConversionDialogOpen(false); void moveQuoteToOrders() }}>Sì</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={undoConfirmationOpen} onOpenChange={(open) => { if (!relatedBusy) setUndoConfirmationOpen(open) }}>
        <DialogContent className="rounded-2xl" hiddenTitle="Conferma ritorno a preventivo">
          <DialogHeader><DialogTitle>Questo ordine tornerà a essere un preventivo</DialogTitle><DialogDescription>Lo stesso foglio verrà riportato in Preventivi. Note, dati e collegamenti resteranno al loro posto.</DialogDescription></DialogHeader>
          {relatedError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{relatedError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11 rounded-xl" disabled={relatedBusy} onClick={() => setUndoConfirmationOpen(false)}>Annulla</Button>
            <Button type="button" className="min-h-11 rounded-xl" disabled={relatedBusy || isReadOnly} onClick={() => { setUndoConfirmationOpen(false); void undoQuoteMove() }}>Conferma</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
