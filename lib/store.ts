import { create } from "zustand"
import {
  addDoc,
  collection,
  doc,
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
export type SlipStatus = "bozza" | "inviato" | "accettato" | "rifiutato" | "da_ordinare" | "ordinato" | "completato"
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
  return false
}
export interface TrashedSlip { slip: Slip; linkedIds: string[]; linkCaptions?: Record<string, { self: string; peer: string }>; taskMeta?: SlipTaskMeta; status?: SlipStatus; orderProgress?: OrderProgress; draftContact?: DraftContactInfo; structuredQuantity?: string; origin?: SlipOrigin }

interface StoreState {
