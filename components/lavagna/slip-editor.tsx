"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useStore, type Slip } from "@/lib/store"
import { getLocalOperatorName } from "@/lib/operator-local"
import { isValidPhoneNumber, labeledPhoneFromSlip, normalizePhoneNumber } from "@/lib/contact-utils"
import { parseSlipNoteHints } from "@/lib/note-hints"
import { cn } from "@/lib/utils"
import { Lock, LockOpen, Trash2, X, Link2, Unlink, Search, ShoppingBasket, UserRound, CalendarDays, Check, ChevronDown, ChevronUp, Flame } from "lucide-react"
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

export function SlipEditor({ onOpenLinked, focusTitleId, onTitleFocusHandled }: { onOpenLinked: (id: string, shelfId: string) => void; focusTitleId: string | null; onTitleFocusHandled: (id: string) => void }) {
  const {
    slips,
    slipOrigins,
    quoteUndoRecords,
    activeSlipId,
    isReadOnly,
    updateSlip,
    saveSlip,
    removeSlip,
    setReadOnly,
    setActiveSlip,
    shelves,
    isSaving,
    lastSavedAt,
    syncError,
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
    structuredQuantities,
    setStructuredQuantity,
    setDraftContactField,
    prefillDraftContact,
    linkDraftContact,
  } = useStore()

  const [linkDialogOpen, setLinkDialogOpen] = useState(false)
  const [conversionDialogOpen, setConversionDialogOpen] = useState(false)
  const [linkSearch, setLinkSearch] = useState("")
  const [relationshipsOpen, setRelationshipsOpen] = useState(false)
  const [organizeOpen, setOrganizeOpen] = useState(false)
  const [contactPanelOpen, setContactPanelOpen] = useState(false)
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
