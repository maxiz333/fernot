import { isRepairShelf } from "./slip-repair"
import type { OrderProgress, PendingSlipMetaFields, Slip, SlipStatus } from "./store"

type MetaKey = keyof PendingSlipMetaFields
type ProgressKey = keyof OrderProgress
type Value = string | number | boolean | null
type Change<K extends string> = { key: K; local: Value; remote: Value }
type Entry<T> = { fields: Partial<T>; base: Partial<T>; conflict?: boolean }

export const readSyncMeta = (slip: Slip): Required<PendingSlipMetaFields> => ({
  status: (slip.appMeta?.status as SlipStatus | undefined) ?? null,
  dueDate: (slip.appMeta?.dueDate as string | undefined) ?? null,
  isDone: Boolean(slip.appMeta?.isDone),
})

export const readSyncProgress = (slip: Slip): OrderProgress => {
  const stored = slip.appMeta?.orderProgress as Partial<OrderProgress> | undefined
  return { requested: stored?.requested ?? null, received: stored?.received ?? 0 }
}

// Older repairs omit status; the editor has always shown them as In corso.
export const sameRepairSyncValue = (key: string, a: unknown, b: unknown) =>
  a === b || (key === "status" && ((a === null && b === "in_corso") || (a === "in_corso" && b === null)))

function reviewEntry<K extends string>(entry: Entry<Record<K, Value>> | undefined, remote: Record<K, Value>, same: (key: K, a: unknown, b: unknown) => boolean = (_key, a, b) => a === b): Change<K>[] {
  if (!entry?.conflict) return []
  return (Object.keys(entry.fields) as K[]).flatMap((key) => {
    const local = entry.fields[key]
    return local !== undefined && !same(key, remote[key], entry.base[key]) && !same(key, remote[key], local) ? [{ key, local, remote: remote[key] }] : []
  })
}

export function reviewSlipSync(slip: Slip | undefined, meta?: Entry<Required<PendingSlipMetaFields>>, progress?: Entry<OrderProgress>, legacyRepairShelfIds: readonly string[] = []) {
  return {
    meta: slip ? reviewEntry<MetaKey>(meta, readSyncMeta(slip), isRepairShelf(slip.shelfId, legacyRepairShelfIds) ? sameRepairSyncValue : undefined) : [],
    progress: slip ? reviewEntry<ProgressKey>(progress, readSyncProgress(slip)) : [],
  }
}
export type SlipSyncReview = ReturnType<typeof reviewSlipSync>
