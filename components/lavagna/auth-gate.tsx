"use client"

import { FormEvent, useEffect, useState } from "react"
import {
  clearInviteHash,
  completeOwnerEmailLinkIfPresent,
  hasPendingInviteLink,
  joinWithInvite,
  peekInviteLink,
  sendOwnerSignInLink,
} from "@/lib/shop-access"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

function italianAuthError(code: string | undefined): string {
  switch (code) {
    case "auth/invalid-email":
      return "Indirizzo email non valido."
    case "auth/user-disabled":
      return "Questo account è disabilitato."
    case "auth/invalid-action-code":
    case "auth/expired-action-code":
      return "Il link non è più valido. Richiedine uno nuovo."
    case "auth/invalid-credential":
      return "Email non corrispondente al link. Controlla e riprova."
    case "auth/too-many-requests":
      return "Troppi tentativi. Attendi qualche minuto e riprova."
    case "auth/network-request-failed":
      return "Connessione non disponibile. Controlla la rete e riprova."
    case "auth/operation-not-allowed":
      return "L’accesso via email non è ancora attivo su Firebase."
    case "auth/unauthorized-continue-uri":
      return "Questo dominio non è autorizzato in Firebase Authentication."
    case "auth/admin-restricted-operation":
      return "Accesso anonimo non ancora attivo su Firebase."
    default:
      return "Operazione non riuscita. Riprova."
  }
}

type GateMode = "waiting" | "ask" | "owner" | "sent" | "confirm-email" | "joining"

/**
 * Staff land here without a session: they need an invite link from the owner.
 * Owner uses passwordless email link. Invite links are processed automatically.
 */
export function AuthGate({ onReady }: { onReady?: () => void }) {
  const [mode, setMode] = useState<GateMode>("waiting")
  const [email, setEmail] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("Preparazione…")

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const emailLinkResult = await completeOwnerEmailLinkIfPresent()
        if (cancelled) return
        if (emailLinkResult === "signed-in") {
          onReady?.()
          return
        }
        if (emailLinkResult === "need-email") {
          setMode("confirm-email")
          setStatus("")
          return
        }
      } catch (cause) {
        const code = cause && typeof cause === "object" && "code" in cause
          ? String((cause as { code?: string }).code)
          : undefined
        if (!cancelled) {
          setError(italianAuthError(code))
          setMode("owner")
        }
        return
      }

      const invite = peekInviteLink()
      if (!invite) {
        if (!cancelled) setMode("ask")
        return
      }
      if (!cancelled) {
        setMode("joining")
        setStatus("Collegamento di questo dispositivo…")
        setBusy(true)
        setError("")
      }
      try {
        await joinWithInvite(invite)
        onReady?.()
      } catch (cause) {
        clearInviteHash()
        const code = cause && typeof cause === "object" && "code" in cause
          ? String((cause as { code?: string }).code)
          : undefined
        if (!cancelled) {
          setError(cause instanceof Error && !code ? cause.message : italianAuthError(code))
          setMode("ask")
        }
      } finally {
        if (!cancelled) setBusy(false)
      }
    }
    void run()
    return () => { cancelled = true }
  }, [onReady])

  useEffect(() => {
    const onHash = () => {
      if (hasPendingInviteLink()) window.location.reload()
    }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])

  const submitOwnerEmail = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError("")
    setBusy(true)
    try {
      await sendOwnerSignInLink(email)
      setMode("sent")
    } catch (cause) {
      const code = cause && typeof cause === "object" && "code" in cause
        ? String((cause as { code?: string }).code)
        : undefined
      setError(italianAuthError(code))
    } finally {
      setBusy(false)
    }
  }

  const submitConfirmEmail = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError("")
    setBusy(true)
    try {
      const result = await completeOwnerEmailLinkIfPresent(email)
      if (result === "signed-in") {
        onReady?.()
        return
      }
      if (result === "need-email") {
        setError("Inserisci l’email a cui abbiamo mandato il link.")
        return
      }
      setError("Link non valido. Richiedine uno nuovo.")
      setMode("owner")
    } catch (cause) {
      const code = cause && typeof cause === "object" && "code" in cause
        ? String((cause as { code?: string }).code)
        : undefined
      setError(italianAuthError(code))
    } finally {
      setBusy(false)
    }
  }

  if (mode === "waiting" || mode === "joining") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-live="polite">
          <div className="mb-3 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
            <h1 className="text-xl font-bold">Fernot</h1>
          </div>
          <p className="text-sm text-muted-foreground" role="status">{status}</p>
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        </section>
      </main>
    )
  }

  if (mode === "sent") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="sent-title">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
            <div>
              <h1 id="sent-title" className="text-xl font-bold">Fernot</h1>
              <p className="text-sm text-muted-foreground">Accesso titolare</p>
            </div>
          </div>
          <p className="text-sm leading-6 text-muted-foreground" role="status">
            Ti abbiamo mandato un link. Aprilo su questo dispositivo per entrare. Se lo apri su un altro dispositivo, ti chiederemo di riscrivere l’email.
          </p>
          <Button type="button" variant="ghost" className="mt-4 w-full text-xs text-muted-foreground" onClick={() => { setMode("owner"); setError("") }}>
            Usa un’altra email
          </Button>
        </section>
      </main>
    )
  }

  if (mode === "confirm-email") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="confirm-title">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
            <div>
              <h1 id="confirm-title" className="text-xl font-bold">Fernot</h1>
              <p className="text-sm text-muted-foreground">Conferma email</p>
            </div>
          </div>
          <form onSubmit={(event) => { void submitConfirmEmail(event) }} className="space-y-4">
            <p className="text-sm leading-6 text-muted-foreground">
              Hai aperto il link su un altro dispositivo. Riscrivi l’email a cui lo abbiamo mandato per completare l’accesso.
            </p>
            <label className="grid gap-1.5 text-sm font-medium">
              Email
              <Input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="h-11 rounded-xl" />
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !email.trim()} className="h-11 w-full rounded-xl">
              {busy ? "Accesso…" : "Completa accesso"}
            </Button>
          </form>
        </section>
      </main>
    )
  }

  if (mode === "owner") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="owner-title">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
            <div>
              <h1 id="owner-title" className="text-xl font-bold">Fernot</h1>
              <p className="text-sm text-muted-foreground">Accesso titolare</p>
            </div>
          </div>
          <form onSubmit={(event) => { void submitOwnerEmail(event) }} className="space-y-4">
            <p className="text-sm leading-6 text-muted-foreground">
              Solo il titolare: inserisci l’email e ti mandiamo un link di accesso (senza password). Lo staff entra col link di accesso dispositivi.
            </p>
            <label className="grid gap-1.5 text-sm font-medium">
              Email
              <Input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="h-11 rounded-xl" />
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !email.trim()} className="h-11 w-full rounded-xl">
              {busy ? "Invio…" : "Mandami il link"}
            </Button>
            <Button type="button" variant="ghost" className="w-full text-xs text-muted-foreground" onClick={() => { setMode("ask"); setError("") }}>
              Torna indietro
            </Button>
          </form>
        </section>
      </main>
    )
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
      <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="access-title">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
          <div>
            <h1 id="access-title" className="text-xl font-bold">Fernot</h1>
            <p className="text-sm text-muted-foreground">Accesso dispositivo</p>
          </div>
        </div>
        <div className="space-y-4">
          <p className="text-sm leading-6 text-muted-foreground">
            Chiedi il link di accesso al titolare. Aprilo su questo dispositivo: non serve email né password. Poi scegli il tuo nome come sempre.
          </p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="button" variant="link" className="h-auto px-0 text-xs text-muted-foreground" onClick={() => { setMode("owner"); setError("") }}>
            Accesso titolare
          </Button>
        </div>
      </section>
    </main>
  )
}
