"use client"

const CONFIG_KEY = "fernot-local-operators-v1"
const SESSION_KEY = "fernot-local-operator-id"

export type LocalOperator = { id: string; name: string; salt: string; pinHash: string }
export type LocalOperatorConfig = { operators: LocalOperator[] }

export function readLocalOperators(): LocalOperator[] {
  if (typeof window === "undefined") return []
  try {
    const value = JSON.parse(window.localStorage.getItem(CONFIG_KEY) ?? "null") as LocalOperatorConfig | null
    if (!value || !Array.isArray(value.operators) || value.operators.length !== 4) return []
    return value.operators
  } catch { return [] }
}

function toHex(bytes: Uint8Array) { return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("") }
function fromHex(value: string) { return Uint8Array.from(value.match(/.{2}/g) ?? [], byte => Number.parseInt(byte, 16)) }

async function hashPin(pin: string, salt: Uint8Array): Promise<string> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"])
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 180_000 }, material, 256)
  return toHex(new Uint8Array(bits))
}

export async function saveLocalOperators(input: Array<{ name: string; pin: string }>) {
  if (input.length !== 4 || input.some(item => !item.name.trim() || !/^\d{4}$/.test(item.pin))) throw new Error("Inserisci quattro nomi e PIN di quattro cifre.")
  const operators: LocalOperator[] = []
  for (let index = 0; index < input.length; index++) {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    operators.push({ id: `operatore-${index + 1}`, name: input[index].name.trim(), salt: toHex(salt), pinHash: await hashPin(input[index].pin, salt) })
  }
  window.localStorage.setItem(CONFIG_KEY, JSON.stringify({ operators } satisfies LocalOperatorConfig))
}

export async function unlockLocalOperator(id: string, pin: string): Promise<boolean> {
  const operator = readLocalOperators().find(item => item.id === id)
  if (!operator || !/^\d{4}$/.test(pin)) return false
  const actual = await hashPin(pin, fromHex(operator.salt))
  if (actual !== operator.pinHash) return false
  window.sessionStorage.setItem(SESSION_KEY, operator.id)
  return true
}

export function getLocalOperatorId(): string | null {
  if (typeof window === "undefined") return null
  const id = window.sessionStorage.getItem(SESSION_KEY)
  return id && readLocalOperators().some(operator => operator.id === id) ? id : null
}

export function getLocalOperatorName(id: string | null | undefined): string | null {
  if (!id) return null
  return readLocalOperators().find(operator => operator.id === id)?.name ?? null
}

export function clearLocalOperatorSession() {
  if (typeof window !== "undefined") window.sessionStorage.removeItem(SESSION_KEY)
}
