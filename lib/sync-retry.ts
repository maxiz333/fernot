const temporaryErrors = new Set(["unavailable", "deadline-exceeded", "aborted", "internal"])

export function isTemporarySyncError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false
  return typeof error.code === "string" && temporaryErrors.has(error.code.replace(/^firestore\//, ""))
}

/** Only retry operations the caller has classified as safe to repeat. */
export function createSyncRetry(
  schedule: (callback: () => void, delay: number) => ReturnType<typeof setTimeout> = setTimeout,
  cancel: (timer: ReturnType<typeof setTimeout>) => void = clearTimeout,
) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const attempts = new Map<string, number>()
  let active = false
  const clear = (key: string) => {
    const timer = timers.get(key)
    if (timer !== undefined) cancel(timer)
    timers.delete(key)
    attempts.delete(key)
  }
  return {
    start() { active = true },
    stop() {
      active = false
      for (const key of timers.keys()) clear(key)
      attempts.clear()
    },
    clear,
    retry(key: string, operation: () => void) {
      if (!active || timers.has(key)) return
      const attempt = attempts.get(key) ?? 0
      attempts.set(key, Math.min(attempt + 1, 5))
      timers.set(key, schedule(() => {
        timers.delete(key)
        if (!active || (typeof navigator !== "undefined" && !navigator.onLine)) { attempts.delete(key); return }
        operation()
      }, Math.min(1500 * 2 ** attempt, 30000)))
    },
  }
}
