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
  const encoded = window.location.hash.slice(INVITE_LINK_PREFIX.length)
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

function clearEmailLinkQuery() {
  if (typeof window === "undefined") return
  const url = new URL(window.location.href)
  ;["apiKey", "oobCode", "mode", "lang", "continueUrl"].forEach((key) => url.searchParams.delete(key))
  const clean = `${url.pathname}${url.search}${url.hash}`
  window.history.replaceState(null, "", clean || "/")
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

/**
 * Completes email-link sign-in when the current URL is a Firebase email link.
 * Returns:
 * - "signed-in" when done
 * - "need-email" when the link was opened on another device (ask user to re-enter email)
 * - "none" when the URL is not an email link
 */
export async function completeOwnerEmailLinkIfPresent(
  emailOverride?: string,
): Promise<"signed-in" | "need-email" | "none"> {
  if (typeof window === "undefined") return "none"
  if (!isSignInWithEmailLink(auth, window.location.href)) return "none"

  const email = (emailOverride?.trim() || readStoredOwnerEmail() || "").trim()
  if (!email) return "need-email"

  await signInWithEmailLink(auth, email, window.location.href)
  clearStoredOwnerEmail()
  clearEmailLinkQuery()
  return "signed-in"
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
