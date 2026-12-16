import { create } from "zustand"
import {
  addDoc,
  collection,
  doc,
  getDocsFromServer,
  where,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  runTransaction,
  deleteField,
  Timestamp,
  type Unsubscribe,
} from "firebase/firestore"
import { db } from "@/lib/firebase"
import { isRepairShelf, repairShelfId, repairLimits } from "@/lib/slip-repair"
import { readSyncMeta, sameRepairSyncValue, readSyncProgress, reviewSlipSync, type SlipSyncReview } from "@/lib/slip-sync-review"
import { createSyncRetry, isTemporarySyncError } from "@/lib/sync-retry"
import { getLocalOperatorId } from "@/lib/operator-local"

export type SlipType = "vuoto" | "contatto" | "preventivo"

export interface Slip {
  id: string
  title: string
  content: string
  shelfId: string
  type: SlipType
  isUrgent: boolean
  createdAt: Date
  updatedAt: Date
  quoteLinesJson?: string
  contactEmail?: string | null
  repairBrand?: string | null
  repairArticle?: string | null
  repairFault?: string | null
  contactNameOverride?: string | null
  contactPhoneOverride?: string | null
  appMeta?: Record<string, unknown>
  createdByOperatorId?: string
  transformedByOperatorId?: string
}

/** Additive metadata stored only when a workflow feature is first used. */
export interface SlipAppMeta {
  dueDate?: string | null
  isDone?: boolean
  status?: SlipStatus
  orderProgress?: OrderProgress
  structuredQuantity?: string
  origin?: SlipOrigin
  quoteUndo?: QuoteUndoRecord | null
  trashedAt?: unknown | null
}

export interface Shelf {
  id: string
  name: string
  icon: string
}

export interface SlipTaskMeta { dueDate: string | null; isDone: boolean }
export interface DraftContactInfo {
  name: string
  phone: string
  nameEdited: boolean
  phoneEdited: boolean
  contactId: string | null
}
export type SlipOrigin = "preventivo"
export type SlipStatus = "bozza" | "inviato" | "accettato" | "rifiutato" | "da_ordinare" | "ordinato" | "in_corso" | "completato"
export interface OrderProgress { requested: number | null; received: number }
export interface PendingOrderProgress { fields: Partial<OrderProgress>; base: Partial<OrderProgress>; conflict?: boolean }
export type PendingSlipMetaFields = { status?: SlipStatus | null; dueDate?: string | null; isDone?: boolean }
export interface PendingSlipMeta { fields: PendingSlipMetaFields; base: PendingSlipMetaFields; conflict?: boolean }
export interface QuoteUndoRecord { originalType: SlipType; originalStatus?: SlipStatus; originalOrigin?: SlipOrigin; originalOrderProgress?: OrderProgress; originalStructuredQuantity?: string; convertedAt: number }
export type QuoteUndoResult = "ok" | "missing" | "conflict" | "save_error"
export function isOrderComplete(id: string, statuses: Record<string, SlipStatus>, progress: Record<string, OrderProgress>): boolean {
  const receipt = progress[id]
  if (receipt?.requested !== null && receipt?.requested !== undefined) return receipt.received >= receipt.requested
  return statuses[id] === "completato"
}
export function isWorkflowClosed(slip: Slip, statuses: Record<string, SlipStatus>, progress: Record<string, OrderProgress>): boolean {
  if (slip.shelfId === "preventivi") return statuses[slip.id] === "accettato" || statuses[slip.id] === "rifiutato"
  if (slip.shelfId === "ordini") return isOrderComplete(slip.id, statuses, progress)
  if (isRepairShelf(slip.shelfId) || isCustomShelfId(slip.shelfId)) return statuses[slip.id] === "completato"
  return false
}
export interface TrashedSlip { slip: Slip; linkedIds: string[]; linkCaptions?: Record<string, { self: string; peer: string }>; taskMeta?: SlipTaskMeta; status?: SlipStatus; orderProgress?: OrderProgress; draftContact?: DraftContactInfo; structuredQuantity?: string; origin?: SlipOrigin }

interface StoreState {
  shelves: Shelf[]
  legacyRepairShelfIds: string[]
  slips: Slip[]
  activeSlipId: string | null
  activeSidebarShelfId: string | null
  isReadOnly: boolean
  searchQuery: string
  isLoading: boolean
  isSaving: boolean
  lastSavedAt: Date | null
  syncError: string | null
  syncReadError: string | null
  /** Bidirectional link graph derived from the Firestore `slipLinks` collection. */
  slipLinks: Record<string, string[]>
  slipLinkCaptions: Record<string, Record<string, string>>
  slipTasks: Record<string, SlipTaskMeta>
  slipStatuses: Record<string, SlipStatus>
  orderProgress: Record<string, OrderProgress>
  pendingOrderProgress: Record<string, PendingOrderProgress>
  pendingSlipMeta: Record<string, PendingSlipMeta>
  draftContactInfo: Record<string, DraftContactInfo>
  structuredQuantities: Record<string, string>
  slipOrigins: Record<string, SlipOrigin>
  quoteUndoRecords: Record<string, QuoteUndoRecord>
  trash: TrashedSlip[]
  allSlips: Slip[]
  pendingSlipEdits: Record<string, PendingSlipEdit>

  // Actions
  loadCustomShelves: () => void
  addShelf: (name: string, icon?: string) => string | null
  removeShelf: (id: string) => Promise<"removed" | "not-empty" | "unavailable">
  renameShelf: (id: string, name: string) => void

  subscribeToSlips: () => Unsubscribe
  addSlip: (input:
      | string
      | {
          shelfId: string
          title?: string
          content?: string
          type?: SlipType
        }, options?: { activate?: boolean }) => Promise<string>
  linkSlipsTogether: (ids: string[]) => Promise<void>
  unlinkSlips: (leftId: string, rightId: string) => Promise<void>
  labelSlipLink: (leftId: string, rightId: string, leftCaption: string, rightCaption: string) => Promise<void>
  setSlipDueDate: (id: string, dueDate: string | null, confirmedRepairDate?: { online: string | null }) => Promise<void>
  setSlipStatus: (id: string, status: SlipStatus) => Promise<void>
  flushSlipMeta: (id: string) => Promise<void>
  retrySlipMeta: () => void
  resolveSlipSync: (id: string, shown: SlipSyncReview, choice: "remote" | "local") => Promise<boolean>
  toggleSlipDone: (id: string) => Promise<void>
  queueSlipMeta: (id: string, changes: PendingSlipMetaFields, confirmedRepairDate?: { online: string | null }) => void
  setOrderProgress: (id: string, progress: Partial<OrderProgress>) => Promise<void>
  retryOrderProgress: () => void
  setStructuredQuantity: (id: string, quantity: string) => Promise<void>
  ensureDraftContact: (id: string) => void
  setDraftContactField: (id: string, field: "name" | "phone", value: string) => void
  prefillDraftContact: (id: string, details: { name?: string; phone?: string }) => void
  linkDraftContact: (id: string, contactId: string) => void
  transformQuoteToOrder: (id: string) => Promise<boolean>
  undoQuoteToOrder: (id: string) => Promise<QuoteUndoResult>
  clearQuoteUndo: (id: string) => void
  restoreSlip: (id: string) => Promise<void>
  emptyTrash: (ids: string[]) => Promise<{ deleted: number; retained: number; error?: string }>
  removeSlip: (id: string) => Promise<void>
  updateSlip: (
    id: string,
    updates: Partial<Pick<Slip, "title" | "content" | "isUrgent" | "shelfId" | "type" | "quoteLinesJson" | "contactEmail" | "repairBrand" | "repairArticle" | "repairFault" | "contactNameOverride" | "contactPhoneOverride">>,
    options?: { persist?: boolean }
  ) => Promise<void>
  saveSlip: (id: string) => Promise<void>
  moveSlipToShelf: (slipId: string, shelfId: string) => Promise<void>

  setActiveSlip: (id: string | null) => void
  setActiveSidebarShelf: (id: string | null) => void
  setReadOnly: (value: boolean) => void
  setSearchQuery: (query: string) => void

  getSlipsByShelf: (shelfId: string) => Slip[]
  getFilteredSlips: () => Slip[]
}

const defaultShelves: Shelf[] = [
  { id: "preventivi", name: "Preventivi", icon: "file-text" },
  { id: "ordini", name: "Ordini Articoli", icon: "package" },
  { id: "clienti", name: "Contatti", icon: "users" },
  { id: "note", name: "Note", icon: "sticky-note" },
  { id: repairShelfId, name: "Riparazioni", icon: "wrench" },
]

const customShelvesKey = "fernot-custom-shelves-v1"
const cleanShelfName = (name: string) => name.trim().replace(/\s+/gu, " ").slice(0, 40)
const normalizedShelfName = (name: string) => cleanShelfName(name).toLocaleLowerCase("it")
const isCustomShelfId = (id: unknown): id is string => typeof id === "string" && /^shelf-[0-9a-f-]{10,48}$/i.test(id)
function readCustomShelves(): Shelf[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(customShelvesKey) ?? "[]")
    if (!Array.isArray(raw)) return []
    const names = new Set(["tutti", ...defaultShelves.filter((shelf) => shelf.id !== repairShelfId).map((shelf) => normalizedShelfName(shelf.name))])
    const ids = new Set<string>()
    return raw.slice(0, 80).flatMap((item) => {
      if (!isCustomShelfId(item?.id) || ids.has(item.id) || typeof item?.name !== "string") return []
      const name = cleanShelfName(item.name), key = normalizedShelfName(name)
      if (!key || names.has(key)) return []
      ids.add(item.id); names.add(key)
      return [{ id: item.id, name, icon: "folder" }]
    })
  } catch { return [] }
}

function shelfConfiguration(custom: Shelf[]) {
  const isLegacy = (shelf: Shelf) => normalizedShelfName(shelf.name) === repairShelfId
  return {
    shelves: [...defaultShelves, ...custom.filter((shelf) => !isLegacy(shelf))],
    legacyRepairShelfIds: custom.filter(isLegacy).map((shelf) => shelf.id)
  }
}

const slipsCollection = collection(db, "slips")
const slipLinksCollection = collection(db, "slipLinks")
const encodeDocPart = (id: string) => encodeURIComponent(id).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
const linkDocId = (left: string, right: string) => [left, right].sort().map(encodeDocPart).join("!")
const metaFromData = (data: Record<string, unknown>) => (data.appMeta && typeof data.appMeta === "object" ? data.appMeta as Record<string, unknown> : {})
const persistedSlipFields = ["title", "content", "shelfId", "type", "isUrgent", "quoteLinesJson", "contactEmail", "repairBrand", "repairArticle", "repairFault", "contactNameOverride", "contactPhoneOverride"] as const
type PersistedSlipField = typeof persistedSlipFields[number]
type EditableSlipFields = Partial<Pick<Slip, PersistedSlipField>>
// Compare legacy sheets using the same defaults shown by the live subscription.
const readEditableSlipFields = (data: Record<string, unknown>): Pick<Slip, PersistedSlipField> => ({
  title: typeof data.title === "string" ? data.title : "Nuovo Foglio",
  content: typeof data.content === "string" ? data.content : "",
  shelfId: typeof data.shelfId === "string" ? data.shelfId : "preventivi",
  type: data.type === "contatto" || data.type === "preventivo" || data.type === "vuoto" ? data.type : "vuoto",
  isUrgent: Boolean(data.isUrgent),
  quoteLinesJson: typeof data.quoteLinesJson === "string" ? data.quoteLinesJson : "",
  contactEmail: typeof data.contactEmail === "string" ? data.contactEmail.trim().slice(0, 254) : null,
  repairBrand: typeof data.repairBrand === "string" ? data.repairBrand.slice(0, repairLimits.brand) : null,
  repairArticle: typeof data.repairArticle === "string" ? data.repairArticle.slice(0, repairLimits.article) : null,
  repairFault: typeof data.repairFault === "string" ? data.repairFault.slice(0, repairLimits.fault) : null,
  contactNameOverride: typeof data.contactNameOverride === "string" ? data.contactNameOverride.slice(0, 130) : null,
  contactPhoneOverride: typeof data.contactPhoneOverride === "string" ? data.contactPhoneOverride.slice(0, 40) : null,
})

interface PendingSlipEdit { fields: EditableSlipFields; base: EditableSlipFields; saved?: EditableSlipFields }
const pendingEditsStorageKey = "fernot-pending-slip-edits-v1"
const pendingOrderProgressStorageKey = "fernot-pending-order-progress-v1"
const pendingSlipMetaStorageKey = "fernot-pending-slip-meta-v1"
const readPendingSlipMeta = (): Record<string, PendingSlipMeta> => {
  if (typeof window === "undefined") return {}
  try {
    const parsed = JSON.parse(window.localStorage.getItem(pendingSlipMetaStorageKey) ?? "{}") as Record<string, PendingSlipMeta>
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => value && typeof value === "object" && value.fields && typeof value.fields === "object" && value.base && typeof value.base === "object"))
  } catch { return {} }
}
const persistPendingSlipMeta = (pending: Record<string, PendingSlipMeta>) => {
  if (typeof window === "undefined") return
  try { if (Object.keys(pending).length) window.localStorage.setItem(pendingSlipMetaStorageKey, JSON.stringify(pending)); else window.localStorage.removeItem(pendingSlipMetaStorageKey) } catch { /* keep the in-memory draft */ }
}
const contactDraftsStorageKey = "fernot-contact-drafts-v1"
const readContactDrafts = (): Record<string, DraftContactInfo> => {
  if (typeof window === "undefined") return {}
  try {
    const parsed = JSON.parse(window.localStorage.getItem(contactDraftsStorageKey) ?? "{}") as Record<string, DraftContactInfo>
    return Object.fromEntries(Object.entries(parsed).filter(([, draft]) => draft && typeof draft.name === "string" && typeof draft.phone === "string"))
  } catch { return {} }
}
const persistContactDrafts = (drafts: Record<string, DraftContactInfo>) => {
  if (typeof window === "undefined") return
  try {
    if (Object.keys(drafts).length) window.localStorage.setItem(contactDraftsStorageKey, JSON.stringify(drafts))
    else window.localStorage.removeItem(contactDraftsStorageKey)
  } catch { /* keep the in-memory draft if storage is unavailable */ }
}
const readPendingSlipEdits = (): Record<string, PendingSlipEdit> => {
  if (typeof window === "undefined") return {}
  try {
    const parsed = JSON.parse(window.localStorage.getItem(pendingEditsStorageKey) ?? "{}") as Record<string, PendingSlipEdit>
    return Object.fromEntries(Object.entries(parsed).filter(([, edit]) => edit && typeof edit === "object" && edit.fields && typeof edit.fields === "object" && edit.base && typeof edit.base === "object"))
  } catch { return {} }
}
const persistPendingSlipEdits = (edits: Record<string, PendingSlipEdit>) => {
  if (typeof window === "undefined") return
  try {
    if (Object.keys(edits).length) window.localStorage.setItem(pendingEditsStorageKey, JSON.stringify(edits))
    else window.localStorage.removeItem(pendingEditsStorageKey)
  } catch { /* keep the in-memory draft if browser storage is unavailable */ }
}
const readPendingOrderProgress = (): Record<string, PendingOrderProgress> => {
  if (typeof window === "undefined") return {}
  try {
    const parsed = JSON.parse(window.localStorage.getItem(pendingOrderProgressStorageKey) ?? "{}") as Record<string, PendingOrderProgress>
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => value && typeof value === "object" && value.fields && typeof value.fields === "object" && value.base && typeof value.base === "object"))
  } catch { return {} }
}
const persistPendingOrderProgress = (pending: Record<string, PendingOrderProgress>) => {
  if (typeof window === "undefined") return
  try {
    if (Object.keys(pending).length) window.localStorage.setItem(pendingOrderProgressStorageKey, JSON.stringify(pending))
    else window.localStorage.removeItem(pendingOrderProgressStorageKey)
  } catch { /* preserve the in-memory queue if browser storage is unavailable */ }
}
const changedFields = (desired: Pick<Slip, PersistedSlipField>, baseline: Pick<Slip, PersistedSlipField>) => Object.fromEntries(persistedSlipFields.filter((key) => desired[key] !== baseline[key]).map((key) => [key, desired[key]])) as Partial<Pick<Slip, PersistedSlipField>>
const persistMeta = async (id: string, changes: Record<string, unknown>) => runTransaction(db, async (tx) => {
  const ref = doc(db, "slips", id)
  const snap = await tx.get(ref)
  if (!snap.exists() || metaFromData(snap.data()).trashedAt) throw new Error("slip_missing_or_trashed")
  const update: Record<string, any> = { updatedAt: serverTimestamp() }
  for (const [key, value] of Object.entries(changes)) {
    if (key === "orderProgress" && value && typeof value === "object") {
      const current = metaFromData(snap.data()).orderProgress as OrderProgress | undefined
      update[`appMeta.${key}`] = { requested: null, received: 0, ...(current ?? {}), ...(value as Partial<OrderProgress>) }
    } else update[`appMeta.${key}`] = value
  }
  tx.update(ref, update as any)
})
const persistOrderProgress = async (id: string, fields: Partial<OrderProgress>, base: Partial<OrderProgress>) => runTransaction(db, async (tx) => {
  const ref = doc(db, "slips", id)
  const snap = await tx.get(ref)
  if (!snap.exists() || metaFromData(snap.data()).trashedAt) throw new Error("slip_missing_or_trashed")
  const stored = metaFromData(snap.data()).orderProgress as Partial<OrderProgress> | undefined
  const current = { requested: stored?.requested ?? null, received: stored?.received ?? 0 }
  for (const key of Object.keys(fields) as (keyof OrderProgress)[]) {
    if (current[key] !== base[key] && current[key] !== fields[key]) throw new Error("order_progress_conflict")
  }
  const next = { ...current, ...fields }
  tx.update(ref, { "appMeta.orderProgress": next, updatedAt: serverTimestamp() })
  return next
})
const defaultTitleByType: Record<SlipType, string> = {
  vuoto: "Nuovo Foglio",
  contatto: "Nuovo Contatto",
  preventivo: "Nuovo Preventivo",
}
const saveQueues = new Map<string, Promise<void>>()
let pendingSaveCount = 0

const beginSaving = (set: (partial: Partial<StoreState>) => void) => {
  pendingSaveCount += 1
  if (pendingSaveCount === 1) {
    set({ isSaving: true })
  }
}

const endSaving = (set: (partial: Partial<StoreState>) => void) => {
  pendingSaveCount = Math.max(0, pendingSaveCount - 1)
  if (pendingSaveCount === 0) {
    set({ isSaving: false })
  }
}

const persistTrackedMeta = async (id: string, changes: Record<string, unknown>, set: (partial: Partial<StoreState>) => void) => {
  beginSaving(set)
  try {
    await persistMeta(id, changes)
    set({ lastSavedAt: new Date(), syncError: null })
  } finally { endSaving(set) }
}

const runSerializedSave = (slipId: string, operation: () => Promise<void>) => {
  const previous = saveQueues.get(slipId) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(operation)
  saveQueues.set(slipId, next)
  return next.finally(() => {
    if (saveQueues.get(slipId) === next) {
      saveQueues.delete(slipId)
    }
  })
}

const toDate = (value: unknown): Date => {
  if (
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate?: unknown }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate()
  }
  if (value instanceof Date) {
    return value
  }
  if (typeof value === "string" || typeof value === "number") {
    return new Date(value)
  }
  return new Date()
}

const autoRetry = createSyncRetry()

export const useStore = create<StoreState>()((set, get) => ({
  shelves: defaultShelves,
  legacyRepairShelfIds: [],
  slips: [],
  activeSlipId: null,
  activeSidebarShelfId: null,
  isReadOnly: false,
  searchQuery: "",
  isLoading: true,
  isSaving: false,
  lastSavedAt: null,
  syncError: null,
  syncReadError: null,
  slipLinks: {},
  slipLinkCaptions: {},
  slipTasks: {},
  slipStatuses: {},
  orderProgress: {},
  pendingOrderProgress: readPendingOrderProgress(),
  pendingSlipMeta: readPendingSlipMeta(),
  draftContactInfo: readContactDrafts(),
  structuredQuantities: {},
  slipOrigins: {},
  quoteUndoRecords: {},
  trash: [],
  allSlips: [],
  pendingSlipEdits: readPendingSlipEdits(),

  loadCustomShelves: () => set(shelfConfiguration(readCustomShelves())),
  addShelf: (name, icon = "folder") => {
    const clean = cleanShelfName(name)
    const key = normalizedShelfName(clean)
    const current = readCustomShelves()
    if (!key || key === "tutti" || current.length >= 80 || [...defaultShelves, ...current].some((shelf) => normalizedShelfName(shelf.name) === key)) return null
    const id = `shelf-${crypto.randomUUID()}`
    const next = [...current, { id, name: clean, icon }]
    try { window.localStorage.setItem(customShelvesKey, JSON.stringify(next)) } catch { return null }
    set(shelfConfiguration(next))
    return id
  },

  removeShelf: async (id) => {
    if (!isCustomShelfId(id) || !get().shelves.some((shelf) => shelf.id === id)) return "unavailable"
    const containsSheets = () => get().allSlips.some((slip) => slip.shelfId === id && !slip.appMeta?.trashedAt && !get().trash.some(({ slip: gone }) => gone.id === slip.id))
      || get().slips.some((slip) => slip.shelfId === id)
      || Object.values(get().pendingSlipEdits).some((entry) => entry.fields.shelfId === id)
    if (containsSheets()) return "not-empty"
    try {
      // Read directly from the server so an empty local cache is never enough to delete.
      const existing = await getDocsFromServer(query(slipsCollection, where("shelfId", "==", id)))
      if (existing.docs.some((entry) => !metaFromData(entry.data()).trashedAt) || containsSheets()) return "not-empty"
      const next = readCustomShelves().filter((shelf) => shelf.id !== id)
      window.localStorage.setItem(customShelvesKey, JSON.stringify(next))
      set({ ...shelfConfiguration(next), activeSidebarShelfId: get().activeSidebarShelfId === id ? null : get().activeSidebarShelfId })
      return "removed"
    } catch { return "unavailable" }
  },

  renameShelf: (id, name) => {
    const clean = cleanShelfName(name)
    const key = normalizedShelfName(clean)
    const current = readCustomShelves()
    if (!isCustomShelfId(id) || !key || key === "tutti" || [...defaultShelves, ...current].some((shelf) => shelf.id !== id && normalizedShelfName(shelf.name) === key)) return
    const next = current.map((shelf) => shelf.id === id ? { ...shelf, name: clean } : shelf)
    try { window.localStorage.setItem(customShelvesKey, JSON.stringify(next)) } catch { return }
    set(shelfConfiguration(next))
  },

  subscribeToSlips: () => {
    autoRetry.start()
    set({ isLoading: !get().allSlips.length, syncReadError: null })
    const slipsQuery = query(slipsCollection, orderBy("updatedAt", "desc"))
    let slipRows: Slip[] = []
    const startupPendingSlipEdits = new Set(Object.keys(get().pendingSlipEdits))
    const startupPendingSlipMeta = new Set(Object.keys(get().pendingSlipMeta))
    let hasReceivedSlipSnapshot = false
    let didRetryStartupQueues = false
    let linkRows: Array<{ id: string; leftId: string; rightId: string; leftCaption?: string; rightCaption?: string }> = []
    const readIssues: { slips?: string; links?: string } = {}
    const showReadIssues = () => set({ syncReadError: readIssues.slips ?? readIssues.links ?? null })
    const publish = (confirmed = false) => {
      const retryMeta: string[] = [], retryProgress: string[] = []
      // The links listener can respond first. Do not clear the board before receiving its slips.
      if (!hasReceivedSlipSnapshot) return
      // Keep unsaved local edits visible; retire them only when the server echoes the exact value.
      const pendingSlipEdits = { ...get().pendingSlipEdits }
      for (const slip of slipRows) {
        const edit = pendingSlipEdits[slip.id]
        if (!edit) continue
        const fields = { ...edit.fields }, base = { ...edit.base }, saved = { ...(edit.saved ?? {}) }
        for (const key of Object.keys(fields) as PersistedSlipField[]) {
          if (confirmed && slip[key] === fields[key] && !saveQueues.has(slip.id)) { delete fields[key]; delete base[key] }
        }
        for (const key of Object.keys(saved) as PersistedSlipField[]) if (confirmed && slip[key] === saved[key] && !saveQueues.has(slip.id)) delete saved[key]
        if (Object.keys(fields).length || Object.keys(saved).length) pendingSlipEdits[slip.id] = { fields, base, ...(Object.keys(saved).length ? { saved } : {}) }
        else delete pendingSlipEdits[slip.id]
      }
      persistPendingSlipEdits(pendingSlipEdits)
      const publishedSlips = slipRows.map((slip) => ({ ...slip, ...(pendingSlipEdits[slip.id]?.saved ?? {}), ...(pendingSlipEdits[slip.id]?.fields ?? {}) }))
      const pendingSlipMeta = { ...get().pendingSlipMeta }
      for (const slip of slipRows) {
        const pending = pendingSlipMeta[slip.id]
        if (!pending) continue
        const meta = slip.appMeta ?? {}, fields = { ...pending.fields }, base = { ...pending.base }
        const keys = Object.keys(fields) as (keyof PendingSlipMetaFields)[]
        const remote = (key: keyof PendingSlipMetaFields) => key === "status" ? ((meta.status as SlipStatus | undefined) ?? null) : key === "dueDate" ? ((meta.dueDate as string | null | undefined) ?? null) : Boolean(meta.isDone)
        const canReconcile = confirmed && !saveQueues.has(slip.id) && !meta.trashedAt
        let conflict = pending.conflict
        if (canReconcile) {
          for (const key of keys) if (remote(key) === fields[key]) { delete fields[key]; delete base[key] }
          if (conflict && keys.every((key) => !(key in fields) || remote(key) === base[key]
            || (isRepairShelf(slip.shelfId, get().legacyRepairShelfIds) && sameRepairSyncValue(key, remote(key), base[key])))) {
            conflict = false
            if (Object.keys(fields).length) retryMeta.push(slip.id)
          }
        }
        if (Object.keys(fields).length) pendingSlipMeta[slip.id] = { fields, base, ...(conflict ? { conflict: true } : {}) }
        else delete pendingSlipMeta[slip.id]
      }
      persistPendingSlipMeta(pendingSlipMeta)
      const displayedSlips = publishedSlips.map((slip) => {
        const fields = pendingSlipMeta[slip.id]?.fields
        if (!fields) return slip
        const appMeta = { ...(slip.appMeta ?? {}), ...fields }
        if (fields.status === null) delete appMeta.status
        return { ...slip, appMeta }
      })
      const slipLinks: Record<string, string[]> = {}
      const slipLinkCaptions: Record<string, Record<string, string>> = {}
      for (const edge of linkRows) {
        slipLinks[edge.leftId] = [...new Set([...(slipLinks[edge.leftId] ?? []), edge.rightId])]
        slipLinks[edge.rightId] = [...new Set([...(slipLinks[edge.rightId] ?? []), edge.leftId])]
        if (edge.leftCaption) (slipLinkCaptions[edge.leftId] ??= {})[edge.rightId] = edge.leftCaption
        if (edge.rightCaption) (slipLinkCaptions[edge.rightId] ??= {})[edge.leftId] = edge.rightCaption
      }
      const isTrashed = (slip: Slip) => Boolean((slip as Slip & { appMeta?: Record<string, unknown> }).appMeta?.trashedAt)
      const active = displayedSlips.filter((slip) => !isTrashed(slip))
      const trash: TrashedSlip[] = displayedSlips.filter(isTrashed).map((slip) => ({
        slip, linkedIds: slipLinks[slip.id] ?? [],
        linkCaptions: Object.fromEntries((slipLinks[slip.id] ?? []).map((peer) => [peer, { self: slipLinkCaptions[slip.id]?.[peer] ?? "", peer: slipLinkCaptions[peer]?.[slip.id] ?? "" }])),
        taskMeta: { dueDate: ((slip as Slip & { appMeta?: Record<string, unknown> }).appMeta?.dueDate as string | null) ?? null, isDone: Boolean((slip as Slip & { appMeta?: Record<string, unknown> }).appMeta?.isDone) },
      }))
      const statuses: Record<string, SlipStatus> = {}, progress: Record<string, OrderProgress> = {}, tasks: Record<string, SlipTaskMeta> = {}, quantities: Record<string, string> = {}, origins: Record<string, SlipOrigin> = {}, undo: Record<string, QuoteUndoRecord> = {}
      const pendingOrderProgress = { ...get().pendingOrderProgress }
      for (const slip of displayedSlips) {
        const meta = (slip as Slip & { appMeta?: Record<string, unknown> }).appMeta ?? {}
        if (meta.status) statuses[slip.id] = meta.status as SlipStatus
        const serverProgress = readSyncProgress(slip)
        const pendingProgress = pendingOrderProgress[slip.id]
        if (pendingProgress) {
          const fields = { ...pendingProgress.fields }, base = { ...pendingProgress.base }
          const keys = Object.keys(fields) as (keyof OrderProgress)[]
          let conflict = pendingProgress.conflict
          if (confirmed && !saveQueues.has(slip.id) && !meta.trashedAt) {
            for (const key of keys) if (serverProgress[key] === fields[key]) { delete fields[key]; delete base[key] }
            if (conflict && keys.every((key) => !(key in fields) || serverProgress[key] === base[key])) {
              conflict = false
              if (Object.keys(fields).length) retryProgress.push(slip.id)
            }
          }
          if (Object.keys(fields).length) pendingOrderProgress[slip.id] = { fields, base, ...(conflict ? { conflict: true } : {}) }
          else delete pendingOrderProgress[slip.id]
        }
        progress[slip.id] = { ...serverProgress, ...(pendingProgress?.fields ?? {}) }
        if (meta.dueDate !== undefined || meta.isDone !== undefined) tasks[slip.id] = { dueDate: (meta.dueDate as string | null) ?? null, isDone: Boolean(meta.isDone) }
        if (typeof meta.structuredQuantity === "string") quantities[slip.id] = meta.structuredQuantity
        if (meta.origin) origins[slip.id] = meta.origin as SlipOrigin
        if (meta.quoteUndo && typeof meta.quoteUndo === "object") undo[slip.id] = meta.quoteUndo as QuoteUndoRecord
      }
      persistPendingOrderProgress(pendingOrderProgress)
      set((state) => ({ allSlips: slipRows, slips: active, pendingSlipEdits, pendingSlipMeta, pendingOrderProgress, trash, slipLinks, slipLinkCaptions, slipStatuses: statuses, orderProgress: progress, slipTasks: tasks, structuredQuantities: quantities, slipOrigins: origins, quoteUndoRecords: undo, activeSlipId: state.activeSlipId === null ? null : active.some((s) => s.id === state.activeSlipId) ? state.activeSlipId : active[0]?.id ?? null, isLoading: false }))
      if (confirmed && !didRetryStartupQueues && typeof navigator !== "undefined" && navigator.onLine) {
        didRetryStartupQueues = true
        startupPendingSlipEdits.forEach((id) => { void get().saveSlip(id) })
        startupPendingSlipMeta.forEach((id) => { void get().flushSlipMeta(id) })
        get().retryOrderProgress()
      } else {
        for (const id of retryProgress) { const pending = get().pendingOrderProgress[id]; if (pending) void get().setOrderProgress(id, pending.fields) }
      }
      for (const id of retryMeta) if (!saveQueues.has(id)) void get().flushSlipMeta(id)
    }
    let unsubscribeSlips: Unsubscribe = () => {}
    let unsubscribeLinks: Unsubscribe = () => {}
    const listenSlips = () => { unsubscribeSlips(); unsubscribeSlips = onSnapshot(
      slipsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        autoRetry.clear("read:slips")
        hasReceivedSlipSnapshot = true
        delete readIssues.slips
        showReadIssues()
        slipRows = snapshot.docs.map((item) => {
          const data = item.data() as Partial<Slip> & { appMeta?: Record<string, unknown> }
          return {
            id: item.id,
            ...readEditableSlipFields(data),
            createdAt: toDate(data.createdAt),
            updatedAt: toDate(data.updatedAt),
            appMeta: data.appMeta,
            ...(typeof data.createdByOperatorId === "string" ? { createdByOperatorId: data.createdByOperatorId } : {}),
            ...(typeof data.transformedByOperatorId === "string" ? { transformedByOperatorId: data.transformedByOperatorId } : {}),
          } satisfies Slip
        })
        publish(!snapshot.metadata?.fromCache && !snapshot.metadata?.hasPendingWrites)
      },
      (error) => {
        readIssues.slips = error.code === "permission-denied"
          ? "Accesso ai fogli rifiutato dal database."
          : error.code === "unavailable"
            ? "Connessione al database non disponibile."
            : "Non riesco ad aggiornare i fogli dal database."
        set({ isLoading: false })
        showReadIssues()
        if (isTemporarySyncError(error)) autoRetry.retry("read:slips", listenSlips)
      }
    ) }
    const listenLinks = () => { unsubscribeLinks(); unsubscribeLinks = onSnapshot(slipLinksCollection, (snapshot) => {
      autoRetry.clear("read:links")
      delete readIssues.links
      showReadIssues()
      if (hasReceivedSlipSnapshot) slipRows = get().allSlips
      linkRows = snapshot.docs.map((item) => ({ id: item.id, ...(item.data() as { leftId: string; rightId: string; leftCaption?: string; rightCaption?: string }) }))
      publish()
    }, (error) => {
      readIssues.links = "Non riesco ad aggiornare i collegamenti."; showReadIssues()
      if (isTemporarySyncError(error)) autoRetry.retry("read:links", listenLinks)
    }) }
    listenSlips(); listenLinks()
    return () => { autoRetry.stop(); unsubscribeSlips(); unsubscribeLinks() }
  },

  addSlip: async (input, options) => {
    const normalizedInput =
      typeof input === "string"
        ? { shelfId: input, type: "vuoto" as SlipType }
        : {
            shelfId: input.shelfId,
            title: input.title,
            content: input.content,
            type: input.type ?? "vuoto",
          }
    const slipType = normalizedInput.type ?? "vuoto"
    const title = normalizedInput.title ?? defaultTitleByType[slipType]
    const content = normalizedInput.content ?? ""
    const needsOperator = (normalizedInput.shelfId === "preventivi" && slipType === "preventivo") || normalizedInput.shelfId === "ordini" || normalizedInput.shelfId === repairShelfId
    const operatorId = needsOperator ? getLocalOperatorId() : null
    if (needsOperator && !operatorId) throw new Error("operator_required")
    const now = new Date()
    const payload = {
      title,
      content,
      shelfId: normalizedInput.shelfId,
      type: slipType,
      isUrgent: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...(operatorId ? { createdByOperatorId: operatorId } : {}),
    }

    try {
      const docRef = await addDoc(slipsCollection, payload)
      const newSlip: Slip = {
        id: docRef.id,
        title,
        content,
        shelfId: normalizedInput.shelfId,
        type: slipType,
        isUrgent: false,
        createdAt: now,
        updatedAt: now,
        ...(operatorId ? { createdByOperatorId: operatorId } : {}),
      }
      set((state) => ({
        slips: [newSlip, ...state.slips.filter((s) => s.id !== docRef.id)],
        allSlips: [newSlip, ...state.allSlips.filter((s) => s.id !== docRef.id)],
        activeSlipId: options?.activate === false ? state.activeSlipId : docRef.id,
        draftContactInfo: (normalizedInput.shelfId === "preventivi" && slipType === "preventivo") || normalizedInput.shelfId === "ordini" || normalizedInput.shelfId === repairShelfId || (normalizedInput.shelfId === "clienti" && slipType === "contatto")
          ? { ...state.draftContactInfo, [docRef.id]: { name: "", phone: "", nameEdited: false, phoneEdited: false, contactId: null } }
          : state.draftContactInfo,
        structuredQuantities: normalizedInput.shelfId === "preventivi" && slipType === "preventivo" ? { ...state.structuredQuantities, [docRef.id]: "" } : state.structuredQuantities,
        syncError: null,
      }))
      return docRef.id
    } catch {
      set({ syncError: "Impossibile creare il foglio su Firestore." })
      throw new Error("addSlip_failed")
    }
  },

  linkSlipsTogether: async (ids) => {
    const validIds = [...new Set(ids)].filter((id) => get().allSlips.some((slip) => slip.id === id))
    if (validIds.length < 2) return
    try {
      await runTransaction(db, async (tx) => {
        const slipRefs = validIds.map((id) => doc(db, "slips", id))
        const slips = await Promise.all(slipRefs.map((ref) => tx.get(ref)))
        if (slips.some((snap) => !snap.exists() || metaFromData(snap.data()).trashedAt)) throw new Error("link_target_missing")
        const edges = [] as Array<{ ref: ReturnType<typeof doc>; snap: Awaited<ReturnType<typeof tx.get>>; leftId: string; rightId: string }>
        for (let i = 0; i < validIds.length; i++) for (let j = i + 1; j < validIds.length; j++) {
          const leftId = validIds[i], rightId = validIds[j]
          const ref = doc(db, "slipLinks", linkDocId(leftId, rightId))
          edges.push({ ref, snap: await tx.get(ref), leftId, rightId })
        }
        for (const edge of edges) if (!edge.snap.exists()) tx.set(edge.ref, { leftId: edge.leftId, rightId: edge.rightId, createdAt: serverTimestamp() })
      })
      set({ syncError: null })
    } catch { set({ syncError: "Impossibile salvare il collegamento." }) }
  },

  unlinkSlips: async (leftId, rightId) => {
    try { await runTransaction(db, async (tx) => { const ref = doc(db, "slipLinks", linkDocId(leftId, rightId)); const snap = await tx.get(ref); if (snap.exists()) tx.delete(ref) }); set({ syncError: null }) }
    catch { set({ syncError: "Impossibile rimuovere il collegamento." }) }
  },

  labelSlipLink: async (leftId, rightId, leftCaption, rightCaption) => {
    try { await runTransaction(db, async (tx) => { const ref = doc(db, "slipLinks", linkDocId(leftId, rightId)); const snap = await tx.get(ref); if (!snap.exists()) throw new Error("link_missing"); const [canonicalLeft, canonicalRight] = [leftId, rightId].sort(); tx.update(ref, { leftCaption: canonicalLeft === leftId ? leftCaption : rightCaption, rightCaption: canonicalRight === rightId ? rightCaption : leftCaption }) }); set({ syncError: null }) }
    catch { set({ syncError: "Impossibile aggiornare il collegamento." }) }
  },

  setSlipDueDate: async (id, dueDate, confirmedRepairDate) => { get().queueSlipMeta(id, { dueDate }, confirmedRepairDate) },

  queueSlipMeta: (id, changes, confirmedRepairDate) => {
    const baseline = get().allSlips.find((slip) => slip.id === id)
    if (!baseline) { set({ syncError: "Il foglio non è sincronizzato: la modifica resta in attesa su questo dispositivo." }); return }
    const meta = baseline.appMeta ?? {}
    set((state) => {
      const prior = state.pendingSlipMeta[id]
      if (confirmedRepairDate) {
        if (!isRepairShelf(baseline.shelfId, state.legacyRepairShelfIds) || saveQueues.has(id) || baseline.appMeta?.trashedAt) return {}
        const review = reviewSlipSync(baseline, prior, state.pendingOrderProgress[id], state.legacyRepairShelfIds)
        if (review.progress.length || review.meta.length !== 1 || review.meta[0].key !== "dueDate" || review.meta[0].remote !== confirmedRepairDate.online) return {}
      }
      const fields = { ...(prior?.fields ?? {}), ...changes }
      const base = { ...(prior?.base ?? {}), ...(confirmedRepairDate ? { dueDate: confirmedRepairDate.online } : {}) }
      for (const key of Object.keys(changes) as (keyof PendingSlipMetaFields)[]) {
        if (!(key in base)) {
          const value = key === "status" ? ((meta.status as SlipStatus | undefined) ?? null)
            : key === "dueDate" ? ((meta.dueDate as string | null | undefined) ?? null)
              : Boolean(meta.isDone)
          base[key] = value as never
        }
      }
      const pendingSlipMeta = { ...state.pendingSlipMeta, [id]: { fields, base } }
      persistPendingSlipMeta(pendingSlipMeta)
      const slipStatuses = { ...state.slipStatuses }
      if (changes.status !== undefined) { if (changes.status === null) delete slipStatuses[id]; else slipStatuses[id] = changes.status }
      const currentTask = state.slipTasks[id] ?? { dueDate: (meta.dueDate as string | null | undefined) ?? null, isDone: Boolean(meta.isDone) }
      const slipTasks = { ...state.slipTasks, [id]: { ...currentTask, ...(changes.dueDate !== undefined ? { dueDate: changes.dueDate } : {}), ...(changes.isDone !== undefined ? { isDone: changes.isDone } : {}) } }
      return { pendingSlipMeta, slipStatuses, slipTasks, syncError: typeof navigator !== "undefined" && !navigator.onLine ? "Offline: la modifica è conservata su questo dispositivo e si sincronizzerà al ritorno della connessione." : null }
    })
  },

  flushSlipMeta: async (id) => {
    if (typeof navigator !== "undefined" && !navigator.onLine) { set({ syncError: "Offline: la modifica è conservata su questo dispositivo e si sincronizzerà al ritorno della connessione." }); return }
    const initial = get().pendingSlipMeta[id]
    if (!initial || !Object.keys(initial.fields).length || initial.conflict) return
    beginSaving(set)
    try {
      await runSerializedSave(id, async () => {
        const pending = get().pendingSlipMeta[id]
        if (!pending || pending.conflict) return
        const captured = { ...pending.fields }, base = { ...pending.base }
        const repair = isRepairShelf(get().allSlips.find((row) => row.id === id)?.shelfId, get().legacyRepairShelfIds)
        await runTransaction(db, async (tx) => {
          const ref = doc(db, "slips", id), snap = await tx.get(ref)
          if (!snap.exists() || metaFromData(snap.data()).trashedAt) throw new Error("slip_missing")
          const remote = metaFromData(snap.data())
          for (const key of Object.keys(captured) as (keyof PendingSlipMetaFields)[]) {
            const remoteValue = key === "status" ? ((remote.status as SlipStatus | undefined) ?? null) : key === "dueDate" ? ((remote.dueDate as string | null | undefined) ?? null) : Boolean(remote.isDone)
            if (remoteValue !== base[key] && remoteValue !== captured[key]
              && !(repair && (sameRepairSyncValue(key, remoteValue, base[key]) || sameRepairSyncValue(key, remoteValue, captured[key])))) throw new Error("slip_meta_conflict")
          }
          const update: Record<string, unknown> = { updatedAt: serverTimestamp() }
          for (const [key, value] of Object.entries(captured)) update[`appMeta.${key}`] = value
          tx.update(ref, update as any)
        })
        set((state) => {
          const latest = state.pendingSlipMeta[id]
          const allSlips = state.allSlips.map((slip) => {
            if (slip.id !== id) return slip
            const appMeta = { ...(slip.appMeta ?? {}), ...captured }
            if (captured.status === null) delete appMeta.status
            return { ...slip, appMeta }
          })
          if (!latest) return { allSlips }
          const fields = { ...latest.fields }, nextBase = { ...latest.base }
          for (const key of Object.keys(captured) as (keyof PendingSlipMetaFields)[]) {
            if (fields[key] === captured[key]) { delete fields[key]; delete nextBase[key] }
            else nextBase[key] = captured[key] as never
          }
          const pendingSlipMeta = { ...state.pendingSlipMeta }
          if (Object.keys(fields).length) pendingSlipMeta[id] = { fields, base: nextBase }
          else delete pendingSlipMeta[id]
          persistPendingSlipMeta(pendingSlipMeta)
          return { pendingSlipMeta, allSlips }
        })
      })
      autoRetry.clear(`meta:${id}`)
      set({ lastSavedAt: new Date(), syncError: null })
    } catch (error) {
      if (isTemporarySyncError(error)) autoRetry.retry(`meta:${id}`, () => { void get().flushSlipMeta(id) })
      else autoRetry.clear(`meta:${id}`)
      if (error instanceof Error && error.message === "slip_meta_conflict") {
        set((state) => { const current = state.pendingSlipMeta[id]; if (!current) return {}; const pendingSlipMeta = { ...state.pendingSlipMeta, [id]: { ...current, conflict: true } }; persistPendingSlipMeta(pendingSlipMeta); return { pendingSlipMeta } })
      } else set({ syncError: "Errore durante il salvataggio. La modifica è conservata su questo dispositivo." })
    } finally { endSaving(set) }
  },

  retrySlipMeta: () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return
    for (const [id, pending] of Object.entries(get().pendingSlipMeta)) if (!pending.conflict) void get().flushSlipMeta(id)
  },

  resolveSlipSync: async (id, shown, choice) => {
    if (typeof navigator !== "undefined" && !navigator.onLine || saveQueues.has(id)) return false
    const state = get()
    const slip = state.allSlips.find((row) => row.id === id)
    if (!slip || slip.appMeta?.trashedAt) return false
    const metaDraft = state.pendingSlipMeta[id], progressDraft = state.pendingOrderProgress[id]
    const latest = reviewSlipSync(slip, metaDraft, progressDraft, state.legacyRepairShelfIds)
    if ((!latest.meta.length && !latest.progress.length) || JSON.stringify(latest) !== JSON.stringify(shown)) return false
    const pendingSlipMeta = { ...state.pendingSlipMeta }, pendingOrderProgress = { ...state.pendingOrderProgress }
    const slipTasks = { ...state.slipTasks }, slipStatuses = { ...state.slipStatuses }, orderProgress = { ...state.orderProgress }
    if (metaDraft?.conflict && latest.meta.length) {
      const fields = { ...metaDraft.fields }, base = { ...metaDraft.base }, remote = readSyncMeta(slip)
      const keys = new Set(latest.meta.map(({ key }) => key))
      // Repair status and completion are written as one state transition.
      if (isRepairShelf(slip.shelfId, state.legacyRepairShelfIds) && (keys.has("status") || keys.has("isDone"))) {
        if ("status" in fields) keys.add("status")
        if ("isDone" in fields) keys.add("isDone")
      }
      for (const key of keys) {
        if (choice === "local") base[key] = remote[key] as never
        else { delete fields[key]; delete base[key] }
      }
      if (Object.keys(fields).length) pendingSlipMeta[id] = { fields, base }
      else delete pendingSlipMeta[id]
      const visible = { ...remote, ...fields }
      slipTasks[id] = { dueDate: visible.dueDate, isDone: visible.isDone }
      if (visible.status) slipStatuses[id] = visible.status
      else delete slipStatuses[id]
    }
    if (progressDraft?.conflict && latest.progress.length) {
      const fields = { ...progressDraft.fields }, base = { ...progressDraft.base }, remote = readSyncProgress(slip)
      for (const { key } of latest.progress) {
        if (choice === "local") base[key] = remote[key] as never
        else { delete fields[key]; delete base[key] }
      }
      if (Object.keys(fields).length) pendingOrderProgress[id] = { fields, base }
      else delete pendingOrderProgress[id]
      orderProgress[id] = { ...remote, ...fields }
    }
    persistPendingSlipMeta(pendingSlipMeta)
    persistPendingOrderProgress(pendingOrderProgress)
    set({ pendingSlipMeta, pendingOrderProgress, slipStatuses, slipTasks, orderProgress })
    if (pendingSlipMeta[id] && !pendingSlipMeta[id].conflict) await get().flushSlipMeta(id)
    const progress = get().pendingOrderProgress[id]
    if (progress && !progress.conflict) await get().setOrderProgress(id, progress.fields)
    return true
  },

  toggleSlipDone: async (id) => {
    const slip = get().allSlips.find((item) => item.id === id)
    if (!slip || slip.appMeta?.trashedAt) return
    const isDone = !(get().slipTasks[id]?.isDone ?? Boolean(slip.appMeta?.isDone))
    get().queueSlipMeta(id, { isDone, ...(isRepairShelf(slip.shelfId, get().legacyRepairShelfIds) ? { status: isDone ? "completato" : "in_corso" } : {}) })
    await get().flushSlipMeta(id)
  },

  setSlipStatus: async (id, status) => {
    const slip = get().allSlips.find((item) => item.id === id)
    get().queueSlipMeta(id, { status, ...(isRepairShelf(slip?.shelfId, get().legacyRepairShelfIds) ? { isDone: status === "completato" } : {}) })
  },

  ensureDraftContact: (id) => set((state) => {
    if (state.draftContactInfo[id]) return {}
    const draftContactInfo = { ...state.draftContactInfo, [id]: { name: "", phone: "", nameEdited: false, phoneEdited: false, contactId: null } }
    persistContactDrafts(draftContactInfo)
    return { draftContactInfo }
  }),

  setDraftContactField: (id, field, value) => set((state) => {
    const current = state.draftContactInfo[id]
    if (!current || current.contactId) return {}
    const draftContactInfo = { ...state.draftContactInfo, [id]: { ...current, [field]: value, [field === "name" ? "nameEdited" : "phoneEdited"]: true } }
    persistContactDrafts(draftContactInfo)
    return { draftContactInfo }
  }),

  prefillDraftContact: (id, details) => set((state) => {
    const current = state.draftContactInfo[id]
    if (!current || current.contactId) return {}
    const draftContactInfo = { ...state.draftContactInfo, [id]: {
      ...current,
      name: current.nameEdited || current.name ? current.name : details.name ?? current.name,
      phone: current.phoneEdited || current.phone ? current.phone : details.phone ?? current.phone,
    } }
    persistContactDrafts(draftContactInfo)
    return { draftContactInfo }
  }),

  linkDraftContact: (id, contactId) => set((state) => {
    const current = state.draftContactInfo[id]
    if (!current || current.contactId) return {}
    const draftContactInfo = { ...state.draftContactInfo, [id]: { ...current, name: "", phone: "", nameEdited: false, phoneEdited: false, contactId } }
    persistContactDrafts(draftContactInfo)
    return { draftContactInfo }
  }),

  setOrderProgress: async (id, progress) => {
    const normalized: Partial<OrderProgress> = {}
    if (progress.requested !== undefined) normalized.requested = progress.requested === null ? null : Math.max(0, Math.floor(progress.requested))
    if (progress.received !== undefined) normalized.received = Math.max(0, Math.floor(progress.received))
    if (normalized.requested === undefined && normalized.received === undefined) return
    if (!Object.keys(normalized).length) return
    const baseline = get().allSlips.find((slip) => slip.id === id)
    if (!baseline) { set({ syncError: "L'ordine non è sincronizzato: la quantità resta conservata su questo dispositivo." }); return }
    set((state) => {
      const prior = state.pendingOrderProgress[id]
      const remoteBase = readSyncProgress(baseline)
      const fields = { ...(prior?.fields ?? {}), ...normalized }
      const base = { ...(prior?.base ?? {}), ...Object.fromEntries(Object.keys(normalized).filter((key) => !(prior && key in prior.fields)).map((key) => [key, remoteBase[key as keyof OrderProgress]])) }
      const pendingOrderProgress = { ...state.pendingOrderProgress, [id]: { fields, base } }
      persistPendingOrderProgress(pendingOrderProgress)
      return { orderProgress: { ...state.orderProgress, [id]: { ...(state.orderProgress[id] ?? { requested: null, received: 0 }), ...normalized } }, pendingOrderProgress, syncError: null }
    })
    if (typeof navigator !== "undefined" && !navigator.onLine) { set({ syncError: "Offline: la quantità è conservata su questo dispositivo e si sincronizzerà al ritorno della connessione." }); return }
    beginSaving(set)
    try {
      await runSerializedSave(id, async () => {
        const current = get().pendingOrderProgress[id]
        if (current?.conflict) return
        const captured = { ...current?.fields }, base = { ...current?.base }
        if (Object.keys(captured).length) {
          const committed = await persistOrderProgress(id, captured, base)
          set((state) => {
            const allSlips = state.allSlips.map((slip) => slip.id === id ? { ...slip, appMeta: { ...(slip.appMeta ?? {}), orderProgress: committed } } : slip)
            const pending = state.pendingOrderProgress[id]
            if (!pending) return { allSlips }
            const fields = { ...pending.fields }, nextBase = { ...pending.base }
            for (const key of Object.keys(captured) as (keyof OrderProgress)[]) {
              if (fields[key] === captured[key]) { delete fields[key]; delete nextBase[key] }
              else nextBase[key] = captured[key] as never
            }
            const pendingOrderProgress = { ...state.pendingOrderProgress }
            if (Object.keys(fields).length) pendingOrderProgress[id] = { fields, base: nextBase }
            else delete pendingOrderProgress[id]
            persistPendingOrderProgress(pendingOrderProgress)
            return { pendingOrderProgress, allSlips }
          })
        }
      })
      autoRetry.clear(`progress:${id}`)
      set({ lastSavedAt: new Date(), syncError: null })
    } catch (error) {
      if (isTemporarySyncError(error)) autoRetry.retry(`progress:${id}`, () => { const pending = get().pendingOrderProgress[id]; if (pending && !pending.conflict) void get().setOrderProgress(id, pending.fields) })
      else autoRetry.clear(`progress:${id}`)
      if (error instanceof Error && error.message === "order_progress_conflict") {
        set((state) => { const current = state.pendingOrderProgress[id]; if (!current) return { syncError: "La quantità è stata modificata altrove." }; const pendingOrderProgress = { ...state.pendingOrderProgress, [id]: { ...current, conflict: true } }; persistPendingOrderProgress(pendingOrderProgress); return { pendingOrderProgress } })
      } else set({ syncError: "Errore durante il salvataggio della ricezione. La quantità è conservata su questo dispositivo." })
    }
    finally { endSaving(set) }
  },
  retryOrderProgress: () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return
    for (const [id, pending] of Object.entries(get().pendingOrderProgress)) if (!pending.conflict) void get().setOrderProgress(id, pending.fields)
  },

  setStructuredQuantity: async (id, quantity) => { try { await persistTrackedMeta(id, { structuredQuantity: quantity }, set) } catch { set({ syncError: "Impossibile salvare la quantità." }) } },

  removeSlip: async (id) => {
    try {
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "slips", id), snap = await tx.get(ref)
        if (!snap.exists()) throw new Error("missing")
        tx.update(ref, { "appMeta.trashedAt": Timestamp.now(), updatedAt: serverTimestamp() })
      })
      const slip = get().slips.find((item) => item.id === id)
      if (slip) {
        const trashed = { ...slip, appMeta: { ...(slip.appMeta ?? {}), trashedAt: Timestamp.now() } }
        set((state) => ({ slips: state.slips.filter((item) => item.id !== id),
          allSlips: state.allSlips.map((item) => item.id === id ? trashed : item),
          activeSlipId: state.activeSlipId === id ? null : state.activeSlipId,
          trash: [{ slip: trashed, linkedIds: state.slipLinks[id] ?? [] }, ...state.trash.filter((entry) => entry.slip.id !== id)], syncError: null }))
      }
    } catch { set({ syncError: "Impossibile spostare il foglio nel cestino." }) }
  },

  restoreSlip: async (id) => {
    try {
      await runSerializedSave(id, () => runTransaction(db, async (tx) => {
        const ref = doc(db, "slips", id), snap = await tx.get(ref)
        if (!snap.exists() || !metaFromData(snap.data()).trashedAt) throw new Error("not_trashed")
        tx.update(ref, { "appMeta.trashedAt": null, updatedAt: serverTimestamp() })
      }))
      const entry = get().trash.find((item) => item.slip.id === id)
      if (entry) set((state) => ({ slips: [entry.slip, ...state.slips.filter((slip) => slip.id !== id)], allSlips: state.allSlips.map((slip) => slip.id === id ? { ...slip, appMeta: { ...(slip.appMeta ?? {}), trashedAt: null } } : slip), trash: state.trash.filter((item) => item.slip.id !== id), syncError: null }))
    } catch { set({ syncError: "Impossibile ripristinare il foglio." }) }
  },

  emptyTrash: async (confirmedIds) => {
    const allowed = new Set(get().trash.map(({ slip }) => slip.id))
    const ids = [...new Set(confirmedIds)].filter((id) => allowed.has(id))
    const deletedIds = new Set<string>()
    const failureReasons = new Set<string>()
    for (const id of ids) {
      try {
        const [left, right] = await Promise.all([
          getDocsFromServer(query(slipLinksCollection, where("leftId", "==", id))),
          getDocsFromServer(query(slipLinksCollection, where("rightId", "==", id))),
        ])
        const linkRefs = [...new Map([...left.docs, ...right.docs].map((snap) => [snap.id, snap.ref])).values()]
        if (linkRefs.length > 450) {
          failureReasons.add("too_many_links")
          continue
        }
        let deleted = false
        await runSerializedSave(id, async () => { deleted = await runTransaction(db, async (tx) => {
          const ref = doc(db, "slips", id)
          const slip = await tx.get(ref)
          if (!slip.exists() || !metaFromData(slip.data()).trashedAt) return false
          const links = await Promise.all(linkRefs.map((link) => tx.get(link)))
          tx.delete(ref)
          for (const link of links) {
            if (link.exists() && (link.data().leftId === id || link.data().rightId === id)) tx.delete(link.ref)
          }
          return true
        }) })
        if (deleted) deletedIds.add(id)
        else failureReasons.add("not_trashed")
      } catch (error) {
        // Leave this sheet unchanged; report why the caller could not finish.
        const code = error && typeof error === "object" && "code" in error
          ? String((error as { code?: string }).code).replace(/^firestore\//, "")
          : ""
        failureReasons.add(code === "permission-denied" ? "permission-denied" : "delete_failed")
      }
    }
    if (deletedIds.size) set((state) => ({
      lastSavedAt: new Date(),
      trash: state.trash.filter(({ slip }) => !deletedIds.has(slip.id)),
      allSlips: state.allSlips.filter((slip) => !deletedIds.has(slip.id)),
    }))
    const retained = ids.length - deletedIds.size
    let error: string | undefined
    if (failureReasons.has("permission-denied")) {
      error = "Eliminazione rifiutata dal database. Controlla di essere collegato con l’account del negozio."
    } else if (failureReasons.has("too_many_links")) {
      error = "Alcuni fogli hanno troppi collegamenti da eliminare in un’unica operazione. Riprova più tardi o contatta assistenza."
    } else if (failureReasons.has("delete_failed")) {
      error = "Impossibile eliminare definitivamente alcuni fogli. Controlla la connessione e riprova."
    }
    if (error) set({ syncError: error })
    else if (deletedIds.size) set({ syncError: null })
    return { deleted: deletedIds.size, retained, ...(error ? { error } : {}) }
  },

  updateSlip: async (id, updates, options) => {
    const shouldPersist = options?.persist ?? true
    const now = new Date()
    const baseline = get().allSlips.find((slip) => slip.id === id)
    if (!baseline) { set({ syncError: "Il foglio non è ancora sincronizzato: le modifiche restano su questo dispositivo." }); return }
    set((state) => {
      const current = state.pendingSlipEdits[id] ?? { fields: {}, base: {}, saved: {} }
      const fields = { ...current.fields, ...updates }
      const base = { ...current.base }
      const saved = { ...(current.saved ?? {}) }
      for (const key of Object.keys(updates) as PersistedSlipField[]) {
        const latestKnownValue = key in saved ? saved[key] : readEditableSlipFields({ ...baseline })[key]
        delete saved[key]
        if (!(key in base)) base[key] = latestKnownValue as never
      }
      const pendingSlipEdits = { ...state.pendingSlipEdits, [id]: { fields, base, ...(Object.keys(saved).length ? { saved } : {}) } }
      persistPendingSlipEdits(pendingSlipEdits)
      return { slips: state.slips.map((s) => s.id === id ? { ...s, ...updates, updatedAt: now } : s), pendingSlipEdits }
    })
    if (shouldPersist) await get().saveSlip(id)
  },

  saveSlip: async (id) => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      set({ syncError: "Offline: le modifiche sono conservate su questo dispositivo e si sincronizzeranno al ritorno della connessione." })
      return
    }
    if (!get().pendingSlipEdits[id] || !Object.keys(get().pendingSlipEdits[id].fields).length) return
    beginSaving(set)
    try {
      await runSerializedSave(id, async () => {
        const currentEdit = get().pendingSlipEdits[id]
        const baseline = get().allSlips.find((s) => s.id === id)
        if (!currentEdit || !baseline) return
        const changed = currentEdit.fields
        const captured = { ...changed }
        if (!Object.keys(captured).length) return
        let committed: EditableSlipFields = {}
        const repair = isRepairShelf(baseline.shelfId, get().legacyRepairShelfIds)
        await runTransaction(db, async (tx) => {
          const ref = doc(db, "slips", id), snap = await tx.get(ref)
          if (!snap.exists() || metaFromData(snap.data()).trashedAt) throw new Error("slip_missing")
          const remote = readEditableSlipFields(snap.data())
          if (repair) committed = {} // The transaction callback may run again.
          for (const key of Object.keys(captured) as PersistedSlipField[]) {
            const remoteValue = remote[key]
            if (remoteValue !== currentEdit.base[key] && remoteValue !== captured[key]) throw new Error("concurrent_edit_conflict")
            if (remoteValue !== captured[key]) committed[key] = captured[key] as never
          }
          if (Object.keys(committed).length) tx.update(ref, { ...committed, updatedAt: serverTimestamp() })
        })
        set((state) => {
          const pendingSlipEdits = { ...state.pendingSlipEdits }, latest = pendingSlipEdits[id]
          if (latest) {
            const fields = { ...latest.fields }, base = { ...latest.base }, saved = { ...(latest.saved ?? {}) }
            for (const key of Object.keys(captured) as PersistedSlipField[]) {
              if (fields[key] === captured[key]) { delete fields[key]; delete base[key]; saved[key] = captured[key] as never }
              else if (repair || key in committed) base[key] = captured[key] as never
            }
            if (Object.keys(fields).length || Object.keys(saved).length) pendingSlipEdits[id] = { fields, base, ...(Object.keys(saved).length ? { saved } : {}) }
            else delete pendingSlipEdits[id]
          }
          persistPendingSlipEdits(pendingSlipEdits)
          return { allSlips: state.allSlips.map((item) => item.id === id ? { ...item, ...committed, updatedAt: Object.keys(committed).length ? new Date() : item.updatedAt } : item), pendingSlipEdits }
        })
      })
      autoRetry.clear(`edit:${id}`)
      set({ lastSavedAt: new Date(), syncError: null })
    } catch (error) {
      if (isTemporarySyncError(error)) autoRetry.retry(`edit:${id}`, () => { void get().saveSlip(id) })
      else autoRetry.clear(`edit:${id}`)
      set({ syncError: error instanceof Error && error.message === "concurrent_edit_conflict" ? "Il foglio è stato modificato da un altro dispositivo. Le tue modifiche sono conservate qui; ricarica prima di riprovare." : "Errore durante l'autosalvataggio. Le modifiche sono conservate su questo dispositivo." })
    } finally {
      endSaving(set)
    }
  },

  moveSlipToShelf: async (slipId, shelfId) => {
    await get().updateSlip(slipId, { shelfId })
  },

  transformQuoteToOrder: async (id) => {
    try {
      const operatorId = getLocalOperatorId()
      if (!operatorId) throw new Error("operator_required")
      let original!: Slip, record!: QuoteUndoRecord
      await runSerializedSave(id, () => runTransaction(db, async (tx) => {
        const ref = doc(db, "slips", id), snap = await tx.get(ref)
        if (!snap.exists()) throw new Error("missing")
        const data = snap.data(), meta = metaFromData(data)
        if (data.shelfId !== "preventivi" || meta.trashedAt) throw new Error("not_quote")
        original = { id, title: String(data.title ?? "Nuovo Foglio"), content: String(data.content ?? ""), shelfId: String(data.shelfId), type: (data.type ?? "vuoto") as SlipType, isUrgent: Boolean(data.isUrgent), createdAt: toDate(data.createdAt), updatedAt: toDate(data.updatedAt) }
        const quantityText = String(meta.structuredQuantity ?? "") || original.content.match(/^\s*(?:quantit[aà]|q\.?\s*ta\.?)\s*:\s*(\d+)\s*$/im)?.[1] || ""
        const priorProgress = meta.orderProgress as OrderProgress | undefined
        const now = Date.now()
        record = {
          originalType: original.type,
          ...(meta.status ? { originalStatus: meta.status as SlipStatus } : {}),
          ...(meta.origin ? { originalOrigin: meta.origin as SlipOrigin } : {}),
          ...(priorProgress ? { originalOrderProgress: priorProgress } : {}),
          ...(typeof meta.structuredQuantity === "string" ? { originalStructuredQuantity: meta.structuredQuantity } : {}),
          convertedAt: now,
        }
        tx.update(ref, { shelfId: "ordini", type: "vuoto", updatedAt: Timestamp.fromMillis(now), transformedByOperatorId: operatorId, "appMeta.status": "da_ordinare", "appMeta.orderProgress": priorProgress ?? { requested: quantityText ? Number(quantityText) : null, received: 0 }, "appMeta.origin": "preventivo", "appMeta.quoteUndo": record })
      }))
      const inferredQuantity = original.content.match(/^\s*(?:quantit[aà]|q\.?\s*ta\.?)\s*:\s*(\d+)\s*$/im)?.[1]
      const nextProgress = record.originalOrderProgress ?? { requested: inferredQuantity ? Number(inferredQuantity) : null, received: 0 }
      set((state) => ({
        slips: state.slips.map((s) => s.id === id ? { ...s, shelfId: "ordini", type: "vuoto", transformedByOperatorId: operatorId, updatedAt: new Date(record.convertedAt) } : s),
        allSlips: state.allSlips.map((s) => s.id === id ? { ...s, shelfId: "ordini", type: "vuoto", transformedByOperatorId: operatorId, updatedAt: new Date(record.convertedAt) } : s),
        activeSidebarShelfId: "ordini", activeSlipId: id,
        slipStatuses: { ...state.slipStatuses, [id]: "da_ordinare" }, orderProgress: { ...state.orderProgress, [id]: nextProgress },
        slipOrigins: { ...state.slipOrigins, [id]: "preventivo" }, quoteUndoRecords: { ...state.quoteUndoRecords, [id]: record }, syncError: null,
      }))
      return true
    } catch { set({ syncError: "Conversione non completata: la scheda può essere cambiata o non è più un preventivo." }); return false }
  },

  undoQuoteToOrder: async (id) => {
    try {
      let restored!: QuoteUndoRecord
      await runSerializedSave(id, () => runTransaction(db, async (tx) => {
        const ref = doc(db, "slips", id), snap = await tx.get(ref)
        if (!snap.exists()) throw new Error("missing")
        const data = snap.data(), meta = metaFromData(data), record = meta.quoteUndo as QuoteUndoRecord | undefined
        if (!record) throw new Error(data.shelfId === "ordini" && meta.origin === "preventivo" ? "conflict" : "no_undo")
        if (data.shelfId !== "ordini" || meta.origin !== "preventivo" || meta.trashedAt) throw new Error("conflict")
        restored = record
        const patch: Record<string, any> = { shelfId: "preventivi", type: record.originalType, updatedAt: serverTimestamp(), transformedByOperatorId: deleteField(), "appMeta.quoteUndo": deleteField(), "appMeta.status": record.originalStatus ?? deleteField(), "appMeta.origin": record.originalOrigin ?? deleteField(), "appMeta.orderProgress": record.originalOrderProgress ?? deleteField(), "appMeta.structuredQuantity": record.originalStructuredQuantity ?? deleteField() }
        tx.update(ref, patch as any)
      }))
      set((state) => { const statuses = { ...state.slipStatuses }, origins = { ...state.slipOrigins }, progress = { ...state.orderProgress }, quantities = { ...state.structuredQuantities }, undo = { ...state.quoteUndoRecords }; if (restored.originalStatus) statuses[id] = restored.originalStatus; else delete statuses[id]; if (restored.originalOrigin) origins[id] = restored.originalOrigin; else delete origins[id]; if (restored.originalOrderProgress) progress[id] = restored.originalOrderProgress; else delete progress[id]; if (restored.originalStructuredQuantity !== undefined) quantities[id] = restored.originalStructuredQuantity; else delete quantities[id]; delete undo[id]; const returned = (slip: Slip) => { if (slip.id !== id) return slip; const copy = { ...slip, shelfId: "preventivi", type: restored.originalType }; delete copy.transformedByOperatorId; return copy }; return { slips: state.slips.map(returned), allSlips: state.allSlips.map(returned), slipStatuses: statuses, slipOrigins: origins, orderProgress: progress, structuredQuantities: quantities, quoteUndoRecords: undo, activeSidebarShelfId: "preventivi", activeSlipId: id, syncError: null } })
      return "ok"
    } catch (error) { const conflict = error instanceof Error && error.message === "conflict"; set({ syncError: conflict ? "Ritorno non disponibile: la scheda è stata spostata, cestinata o modificata in conflitto." : "Impossibile annullare la conversione." }); return conflict ? "conflict" : "save_error" }
  },

  clearQuoteUndo: (id) => { void persistMeta(id, { quoteUndo: null }).catch(() => set({ syncError: "Impossibile aggiornare il promemoria di annullamento." })); set((state) => { const quoteUndoRecords = { ...state.quoteUndoRecords }; delete quoteUndoRecords[id]; return { quoteUndoRecords } }) },

  setActiveSlip: (id) => set({ activeSlipId: id }),
  setActiveSidebarShelf: (id) => set({ activeSidebarShelfId: id }),
  setReadOnly: (value) => set({ isReadOnly: value }),
  setSearchQuery: (query) => set({ searchQuery: query }),

  getSlipsByShelf: (shelfId) => {
    return get().slips.filter((s) => s.shelfId === shelfId)
  },

  getFilteredSlips: () => {
    const { slips, searchQuery, activeSidebarShelfId, legacyRepairShelfIds } = get()
    let filtered = slips

    const queryText = searchQuery.trim().toLocaleLowerCase("it")
    // La ricerca usa tutte le schede attive, indipendentemente dallo scaffale aperto.
    if (queryText) {
      const normalizedPhoneQuery = queryText.replace(/\D/g, "")
      filtered = filtered.filter(
        (s) => s.title.toLocaleLowerCase("it").includes(queryText) || s.content.toLocaleLowerCase("it").includes(queryText) || s.contactEmail?.toLocaleLowerCase("it").includes(queryText) || [s.repairBrand, s.repairArticle, s.repairFault].some((value) => value?.toLocaleLowerCase("it").includes(queryText)) || s.contactNameOverride?.toLocaleLowerCase("it").includes(queryText) || (normalizedPhoneQuery.length >= 3 && (s.content.replace(/\D/g, "").includes(normalizedPhoneQuery) || s.contactPhoneOverride?.replace(/\D/g, "").includes(normalizedPhoneQuery)))
      )
    } else if (activeSidebarShelfId === "preventivi") {
      filtered = filtered.filter((s) => s.shelfId === "preventivi" && s.type === "preventivo")
    } else if (activeSidebarShelfId === "note") {
      filtered = filtered.filter((s) => s.shelfId === "note" || (s.shelfId === "preventivi" && s.type === "vuoto"))
    } else if (activeSidebarShelfId === repairShelfId) {
      filtered = filtered.filter((s) => isRepairShelf(s.shelfId, legacyRepairShelfIds))
    } else if (activeSidebarShelfId) {
      filtered = filtered.filter((s) => s.shelfId === activeSidebarShelfId)
    } else {
      filtered = filtered.filter((s) => s.shelfId === "preventivi" || s.shelfId === "ordini" || s.shelfId === "note" || isRepairShelf(s.shelfId, legacyRepairShelfIds) || isCustomShelfId(s.shelfId))
    }

    return [...filtered].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  },
}))
