"use client"

import { FormEvent, useEffect, useState } from "react"
import {
  clearInviteHash,
  hasPendingInviteLink,
  joinWithInvite,
  peekInviteLink,
  signInOwner,
} from "@/lib/shop-access"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

function italianAuthError(code: string | undefined): string {
  switch (code) {
    case "auth/invalid-email":
      return "Indirizzo email non valido."
    case "auth/user-disabled":
      return "Questo account è disabilitato."
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Email o password non corretti."
    case "auth/too-many-requests":
      return "Troppi tentativi. Attendi qualche minuto e riprova."
    case "auth/network-request-failed":
      return "Connessione non disponibile. Controlla la rete e riprova."
    case "auth/operation-not-allowed":
      return "Il metodo di accesso non è ancora attivo su Firebase."
    case "auth/admin-restricted-operation":
      return "Accesso anonimo non ancora attivo su Firebase."
    default:
      return "Operazione non riuscita. Riprova."
  }
}

/**
 * Staff land here without a session: they need an invite link from the owner.
 * Owner can open the small email/password form. Invite links are processed automatically.
 */
export function AuthGate({ onReady }: { onReady?: () => void }) {
  const [mode, setMode] = useState<"waiting" | "ask" | "owner" | "joining">("waiting")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("Preparazione…")

  useEffect(() => {
    let cancelled = false
    const run = async () => {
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

  const submitOwner = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError("")
    setBusy(true)
    try {
      await signInOwner(email, password)
      onReady?.()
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
          <form onSubmit={(event) => { void submitOwner(event) }} className="space-y-4">
            <p className="text-sm leading-6 text-muted-foreground">
              Solo il titolare inserisce email e password (accesso, non registrazione). Lo staff entra con il link di accesso, senza digitare queste credenziali.
            </p>
            <label className="grid gap-1.5 text-sm font-medium">
              Email
              <Input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="h-11 rounded-xl" />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Password
              <Input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="h-11 rounded-xl" />
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !email.trim() || !password} className="h-11 w-full rounded-xl">
              {busy ? "Accesso…" : "Entra come titolare"}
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
