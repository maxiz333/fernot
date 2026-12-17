"use client"

import {
  isSignInWithEmailLink,
  sendSignInLinkToEmail,
  signInAnonymously,
  signInWithEmailLink,
  type User,
} from "firebase/auth"
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  type DocumentData,
} from "firebase/firestore"
import { auth, db } from "@/lib/firebase"
import {
  saveSharedOperatorMap,
  type SharedLocalOperator,
} from "@/lib/operator-local"

export const INVITE_LINK_PREFIX = "#fernot-invite="
export const OWNER_EMAIL_STORAGE_KEY = "emailForSignIn"

/** Pinned titolare email — must match firestore.rules ownerEmail(). */
export const OWNER_EMAIL = "mrattazzi03@gmail.com"

function emailsMatch(a: string | null | undefined, b: string): boolean {
  return typeof a === "string" && a.trim().toLowerCase() === b.trim().toLowerCase()
}

/** Owner = verified email-link user matching OWNER_EMAIL. Staff = anonymous with devices/{uid}. */
export function isShopOwner(user: User | null | undefined): boolean {
  if (!user || user.isAnonymous) return false
  return Boolean(user.emailVerified && emailsMatch(user.email, OWNER_EMAIL))
}

/** @deprecated Use isShopOwner — kept for any leftover imports during rename. */
export const isPasswordOwner = isShopOwner

export function hasPendingInviteLink(): boolean {
  return typeof window !== "undefined" && window.location.hash.startsWith(INVITE_LINK_PREFIX)
}

export function hasPendingOwnerEmailLink(): boolean {
  if (typeof window === "undefined") return false
  return isSignInWithEmailLink(auth, window.location.href)
}

/** Strip whitespace/newlines that Mail and iOS often insert when copying long URLs. */
export function normalizePastedAuthLink(raw: string): string {
  return raw.replace(/\s+/g, "").trim()
}

function parseInvitePayload(encoded: string): InvitePayload | null {
  try {
    const payload = JSON.parse(decodeURIComponent(encoded)) as DocumentData
    if (payload.version !== 2 || typeof payload.token !== "string" || payload.token.length < 32) return null
    const operators = validateOperators(payload.operators)
    if (!operators) return null
    return { version: 2, token: payload.token, operators }
  } catch {
    return null
  }
}

/**
 * Parse a staff invite from a pasted full URL, hash-only fragment, or current location hash.
 * Returns null when the invite marker is absent or the payload is malformed.
 */
export function parseInviteLinkInput(raw: string): InvitePayload | null {
  const cleaned = normalizePastedAuthLink(raw)
  if (!cleaned) return null
  const markerIndex = cleaned.indexOf(INVITE_LINK_PREFIX)
  if (markerIndex === -1) return null
  return parseInvitePayload(cleaned.slice(markerIndex + INVITE_LINK_PREFIX.length))
}

export function isOwnerEmailSignInLink(url: string): boolean {
  const cleaned = normalizePastedAuthLink(url)
  if (!cleaned) return false
  try {
    return isSignInWithEmailLink(auth, cleaned)
  } catch {
    return false
  }
}

export type PastedAuthLink =
  | { kind: "invite"; payload: InvitePayload }
  | { kind: "email-link"; url: string }
  | { kind: "malformed-invite" }
  | { kind: "unrecognized" }

/**
 * Classify a pasted auth URL for Home Screen / isolated-storage login.
 * Invite hashes are checked before Firebase email links.
 */
export function classifyPastedAuthLink(raw: string): PastedAuthLink {
  const cleaned = normalizePastedAuthLink(raw)
  if (!cleaned) return { kind: "unrecognized" }

  if (cleaned.includes(INVITE_LINK_PREFIX)) {
    const payload = parseInviteLinkInput(cleaned)
    return payload ? { kind: "invite", payload } : { kind: "malformed-invite" }
  }

  if (isOwnerEmailSignInLink(cleaned)) {
    return { kind: "email-link", url: cleaned }
  }

  return { kind: "unrecognized" }
}

function randomInviteToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

function validateOperators(operators: unknown): SharedLocalOperator[] | null {
  if (!Array.isArray(operators) || operators.length !== 4) return null
  const validated = operators.map((operator, index) => {
    const row = operator as { id?: unknown; name?: unknown }
    return {
      id: row?.id,
      name: typeof row?.name === "string" ? row.name.trim() : "",
      expectedId: `operatore-${index + 1}`,
    }
  })
  if (validated.some((item) => item.id !== item.expectedId || !item.name || item.name.length > 80)) return null
  return validated.map(({ id, name }) => ({ id: id as string, name }))
}

export function peekInviteLink(): InvitePayload | null {
  if (!hasPendingInviteLink()) return null
  return parseInviteLinkInput(window.location.hash)
}

export type InvitePayload = {
  version: 2
  token: string
  operators: SharedLocalOperator[]
}

export function clearInviteHash() {
  if (typeof window === "undefined") return
  if (!window.location.hash.startsWith(INVITE_LINK_PREFIX)) return
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`)
}

/** Remove Firebase email-link query params from the current address bar. */
export function clearEmailLinkQuery() {
  if (typeof window === "undefined") return
  const url = new URL(window.location.href)
  ;["apiKey", "oobCode", "mode", "lang", "continueUrl"].forEach((key) => url.searchParams.delete(key))
  const clean = `${url.pathname}${url.search}${url.hash}`
  window.history.replaceState(null, "", clean || "/")
}

function authErrorCode(cause: unknown): string | undefined {
  if (cause && typeof cause === "object" && "code" in cause) {
    return String((cause as { code?: string }).code)
  }
  return undefined
}

/** True when Firebase rejected a one-time email link as expired, used, or malformed. */
export function isStaleOwnerEmailLinkError(cause: unknown): boolean {
  const code = authErrorCode(cause)
  return code === "auth/invalid-action-code" || code === "auth/expired-action-code"
}

/**
 * Drop stale email-link URL params and any stored emailForSignIn so the owner can
 * request a fresh link without being trapped in confirm-email / invalid-link loops.
 */
export function abandonStaleOwnerEmailLink(): void {
  clearStoredOwnerEmail()
  clearEmailLinkQuery()
}

export function readStoredOwnerEmail(): string | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(OWNER_EMAIL_STORAGE_KEY)
  } catch {
    return null
  }
}

export function storeOwnerEmailForSignIn(email: string) {
  window.localStorage.setItem(OWNER_EMAIL_STORAGE_KEY, email.trim())
}

export function clearStoredOwnerEmail() {
  try {
    window.localStorage.removeItem(OWNER_EMAIL_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

export async function sendOwnerSignInLink(email: string): Promise<void> {
  const trimmed = email.trim()
  await sendSignInLinkToEmail(auth, trimmed, {
    url: `${window.location.origin}${window.location.pathname || "/"}`,
    handleCodeInApp: true,
  })
  storeOwnerEmailForSignIn(trimmed)
}

export type CompleteOwnerEmailLinkResult =
  | "signed-in"
  | "need-email"
  | "none"
  | "invalid-link"

/**
 * Completes email-link sign-in for the current page URL, or an explicitly pasted link URL.
 * Returns:
 * - "signed-in" when done
 * - "need-email" when the link was opened/pasted without a stored email (ask user to re-enter email)
 * - "none" when the URL is not an email link
 * - "invalid-link" when the action code is expired/used/invalid (stale URL/state is cleared)
 */
export async function completeOwnerEmailLinkIfPresent(
  emailOverride?: string,
  linkUrl?: string,
): Promise<CompleteOwnerEmailLinkResult> {
  if (typeof window === "undefined") return "none"
  const href = linkUrl ? normalizePastedAuthLink(linkUrl) : window.location.href
  if (!href || !isSignInWithEmailLink(auth, href)) return "none"

  const email = (emailOverride?.trim() || readStoredOwnerEmail() || "").trim()
  if (!email) return "need-email"

  try {
    await signInWithEmailLink(auth, email, href)
    clearStoredOwnerEmail()
    // Always scrub the address bar if it still looks like an email link (pasted
    // completion may have been preceded by opening the same URL in this tab).
    clearEmailLinkQuery()
    return "signed-in"
  } catch (cause) {
    if (isStaleOwnerEmailLinkError(cause)) {
      abandonStaleOwnerEmailLink()
      return "invalid-link"
    }
    throw cause
  }
}

export async function createDeviceInviteLink(operators: SharedLocalOperator[]): Promise<string> {
  if (!isShopOwner(auth.currentUser)) {
    throw new Error("Solo il titolare può creare un link di accesso.")
  }
  const validated = validateOperators(operators)
  if (!validated) throw new Error("La mappa profili su questo browser non è completa.")

  const existing = await getDocs(collection(db, "invites"))
  await Promise.all(existing.docs.map((entry) => deleteDoc(entry.ref)))

  const token = randomInviteToken()
  await setDoc(doc(db, "invites", token), {
    createdAt: serverTimestamp(),
    createdBy: auth.currentUser!.uid,
  })

  const payload: InvitePayload = { version: 2, token, operators: validated }
  return `${window.location.origin}${window.location.pathname}${INVITE_LINK_PREFIX}${encodeURIComponent(JSON.stringify(payload))}`
}

export async function revokeAllJoinedDevices(): Promise<number> {
  if (!isShopOwner(auth.currentUser)) {
    throw new Error("Solo il titolare può revocare i dispositivi.")
  }
  const snapshot = await getDocs(collection(db, "devices"))
  await Promise.all(snapshot.docs.map((entry) => deleteDoc(entry.ref)))
  return snapshot.size
}

export async function deviceRegistrationExists(uid: string): Promise<boolean> {
  const snap = await getDoc(doc(db, "devices", uid))
  return snap.exists()
}

export async function joinWithInvite(payload: InvitePayload): Promise<void> {
  if (isShopOwner(auth.currentUser)) {
    throw new Error("Sei collegato come titolare. Apri il link su un altro dispositivo per lo staff.")
  }

  let user = auth.currentUser
  if (!user) {
    const credential = await signInAnonymously(auth)
    user = credential.user
  }

  const inviteSnap = await getDoc(doc(db, "invites", payload.token))
  const alreadyJoined = await deviceRegistrationExists(user.uid)

  if (!inviteSnap.exists()) {
    if (alreadyJoined) {
      // Stale invite, but this device already has access: still refresh local profiles.
      saveSharedOperatorMap(payload.operators, true)
      clearInviteHash()
      return
    }
    await auth.signOut()
    throw new Error("Questo link non è più valido. Chiedi un nuovo link al titolare.")
  }

  if (!alreadyJoined) {
    await setDoc(doc(db, "devices", user.uid), {
      token: payload.token,
      createdAt: serverTimestamp(),
      label: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 120) : "dispositivo",
    })
  }

  saveSharedOperatorMap(payload.operators, alreadyJoined)
  clearInviteHash()
}
